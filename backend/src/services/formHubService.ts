import ExcelJS from "exceljs";
import type { Prisma } from "@prisma/client";
import prisma from "../lib/prisma.js";
import { hasAnyRole } from "../lib/auth.js";
import type { JwtPayload } from "../lib/auth.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../lib/errors.js";
import { koboClient } from "./kobo.service.js";
import { deleteGoogleRow, pushGoogleEdit } from "./googleFormsService.js";

// ----------------------------------------------------------------------
// FORMS HUB — Kobo (and later Google) forms shown as "question → answer"
// tables. Admins see everything; every other user sees only the entries
// that belong to them (their name matched from the form's Animator / Staff
// question, or entries they filled in the app).
// ----------------------------------------------------------------------

const isAdminUser = (u: JwtPayload) => hasAnyRole(u, ["super_admin", "tech_admin", "center_admin"]);

type Choice = { name: string; label: string };
type Column = { key: string; label: string; type: string; choices?: Choice[] };

// Question types that are technical / layout only — never shown as columns.
const HIDDEN_TYPES = new Set([
  "start", "end", "today", "deviceid", "subscriberid", "simserial", "phonenumber", "username",
  "audit", "note", "calculate", "begin_group", "end_group", "begin_repeat", "end_repeat",
  "begin", "hidden", "xml-external",
]);

const prettifyKey = (k: string) => {
  const last = k.split("/").pop() || k;
  return last.replace(/_+/g, " ").trim();
};

function buildColumns(schema: any, sampleRows: Record<string, any>[]): Column[] {
  const fields: any[] = Array.isArray(schema?.fields) ? schema.fields : [];
  const choicesByList: Record<string, Choice[]> = schema?.choices ?? {};
  const cols: Column[] = fields
    .filter((f) => f?.name && !HIDDEN_TYPES.has(String(f.type)))
    .map((f) => ({
      key: String(f.name),
      label: String(f.label || f.name),
      type: String(f.type || "text"),
      choices: f.listName ? choicesByList[f.listName] : undefined,
    }));
  if (cols.length) return cols;

  // schema not synced yet (older sync): fall back to the keys in the data
  const seen = new Set<string>();
  for (const row of sampleRows.slice(0, 50)) {
    for (const k of Object.keys(row)) {
      const base = k.split("/").pop() || k;
      if (k.startsWith("_") || base.startsWith("_") || ["start", "end", "today", "meta", "formhub"].some((x) => k === x || k.startsWith(x + "/"))) continue;
      if (typeof row[k] === "object" && row[k] !== null && !Array.isArray(row[k])) continue;
      seen.add(base);
    }
  }
  return Array.from(seen).map((k) => ({ key: k, label: prettifyKey(k), type: "text" }));
}

// data keys may carry a group path ("group_a/field"); find the real key
function dataKeyFor(data: Record<string, any>, name: string): string {
  if (name in data) return name;
  const hit = Object.keys(data).find((k) => k.endsWith("/" + name));
  return hit ?? name;
}

function rawValue(data: Record<string, any>, col: Column): unknown {
  return data[dataKeyFor(data, col.key)];
}

function display(col: Column, raw: unknown): string {
  if (raw == null || raw === "") return "";
  const pick = (v: string) => col.choices?.find((c) => c.name === v)?.label ?? v;
  if (col.type === "select_one") return pick(String(raw));
  if (col.type === "select_multiple") {
    const parts = Array.isArray(raw) ? raw.map(String) : String(raw).split(/\s+/).filter(Boolean);
    return parts.map(pick).join(", ");
  }
  if (typeof raw === "object") return JSON.stringify(raw);
  const str = String(raw);
  // readable dates instead of 2026-12-04T15:10:00+05:30
  if (col.type === "date" && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    const [y, m, d] = str.slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }
  if (col.type === "datetime" && /^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const dt = new Date(str);
    if (!isNaN(dt.getTime()))
      return dt.toLocaleString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  }
  return str;
}

const IST_MS = 5.5 * 3600 * 1000;
const istStart = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d) - IST_MS);

type TableQuery = {
  month?: string;
  from?: string;
  to?: string;
  animator?: string;
  q?: string;
  requests?: string;
  page?: number;
  limit?: number;
};

function dateRange(q: TableQuery): { gte?: Date; lt?: Date } {
  if (q.month && /^\d{4}-\d{2}$/.test(q.month)) {
    const [y, m] = q.month.split("-").map(Number);
    return { gte: istStart(y, m, 1), lt: m === 12 ? istStart(y + 1, 1, 1) : istStart(y, m + 1, 1) };
  }
  const out: { gte?: Date; lt?: Date } = {};
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) {
    const [y, m, d] = q.from.split("-").map(Number);
    out.gte = istStart(y, m, d);
  }
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) {
    const [y, m, d] = q.to.split("-").map(Number);
    out.lt = new Date(istStart(y, m, d).getTime() + 24 * 3600 * 1000);
  }
  return out;
}

async function loadTemplate(templateId: string) {
  const t = await prisma.formTemplate.findUnique({ where: { id: templateId } });
  if (!t || !["kobo", "google"].includes(t.externalSource || "")) throw new NotFoundError("Form");
  return t;
}

const scopeWhere = (user: JwtPayload, templateId: string): Prisma.FormSubmissionWhereInput => ({
  templateId,
  ...(isAdminUser(user) ? {} : { animatorUserId: user.userId }),
});

// ── 1. list of forms (left side) ───────────────────────────────────────
export async function listHubForms(user: JwtPayload) {
  const templates = await prisma.formTemplate.findMany({
    where: { externalSource: { in: ["kobo", "google"] }, isActive: true },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, externalSource: true, description: true, schema: true },
  });
  const counts = await prisma.formSubmission.groupBy({
    by: ["templateId"],
    where: isAdminUser(user) ? {} : { animatorUserId: user.userId },
    _count: { _all: true },
  });
  const c = new Map(counts.map((x) => [x.templateId, x._count._all]));
  const monthStart = dateRange({ month: new Date(Date.now() + IST_MS).toISOString().slice(0, 7) }).gte!;
  const monthCounts = await prisma.formSubmission.groupBy({
    by: ["templateId"],
    where: { ...(isAdminUser(user) ? {} : { animatorUserId: user.userId }), submittedAt: { gte: monthStart } },
    _count: { _all: true },
  });
  const mc = new Map(monthCounts.map((x) => [x.templateId, x._count._all]));

  return templates.map((t) => {
    const link = (t.schema as any)?.meta?.fillLink || (t.description?.startsWith("http") ? t.description : null);
    return {
      id: t.id,
      name: t.name,
      source: t.externalSource as "kobo" | "google",
      fillLink: link as string | null,
      count: c.get(t.id) ?? 0,
      thisMonth: mc.get(t.id) ?? 0,
    };
  });
}

// ── 2. the table (right side) ──────────────────────────────────────────
async function filteredRows(user: JwtPayload, templateId: string, query: TableQuery) {
  const template = await loadTemplate(templateId);
  const range = dateRange(query);
  const where: Prisma.FormSubmissionWhereInput = {
    ...scopeWhere(user, templateId),
    ...(isAdminUser(user) && query.requests ? { deleteRequestedAt: { not: null } } : {}),
    ...(range.gte || range.lt ? { submittedAt: { ...(range.gte ? { gte: range.gte } : {}), ...(range.lt ? { lt: range.lt } : {}) } } : {}),
    ...(isAdminUser(user) && query.animator
      ? query.animator === "unmatched"
        ? { animatorUserId: null }
        : { animatorUserId: query.animator }
      : {}),
  };
  const subs = await prisma.formSubmission.findMany({ where, orderBy: { submittedAt: "desc" } });
  const columns = buildColumns(template.schema, subs.map((s) => (s.data as Record<string, any>) || {}));

  let rows = subs.map((s) => {
    const data = (s.data as Record<string, any>) || {};
    const answers: Record<string, string> = {};
    for (const col of columns) answers[col.key] = display(col, rawValue(data, col));
    return {
      id: s.id,
      submittedAt: s.submittedAt,
      animatorName: s.animatorName || "",
      animatorMatched: !!s.animatorUserId,
      syncStatus: s.koboSyncStatus || "",
      deleteRequested: !!s.deleteRequestedAt,
      answers,
    };
  });

  const needle = (query.q || "").trim().toLowerCase();
  if (needle) {
    rows = rows.filter(
      (r) =>
        r.animatorName.toLowerCase().includes(needle) ||
        Object.values(r.answers).some((v) => v.toLowerCase().includes(needle)),
    );
  }
  return { template, columns, rows };
}

export async function getHubTable(user: JwtPayload, templateId: string, query: TableQuery) {
  const { template, columns, rows } = await filteredRows(user, templateId, query);
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 30, 1), 200);

  const admin = isAdminUser(user);
  let animators: { id: string; name: string; count: number }[] = [];
  let unmatched = 0;
  let deleteRequests = 0;
  if (admin) {
    deleteRequests = await prisma.formSubmission.count({ where: { templateId, deleteRequestedAt: { not: null } } });
    const g = await prisma.formSubmission.groupBy({
      by: ["animatorUserId"],
      where: { templateId },
      _count: { _all: true },
    });
    const ids = g.map((x) => x.animatorUserId).filter((x): x is string => !!x);
    const us = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
    const nm = new Map(us.map((u) => [u.id, u.fullName]));
    animators = g
      .filter((x) => x.animatorUserId)
      .map((x) => ({ id: x.animatorUserId as string, name: nm.get(x.animatorUserId as string) || "—", count: x._count._all }))
      .sort((a, b) => a.name.localeCompare(b.name));
    unmatched = g.find((x) => !x.animatorUserId)?._count._all ?? 0;
  }

  return {
    form: { id: template.id, name: template.name, source: template.externalSource },
    columns: columns.map(({ key, label, type }) => ({ key, label, type })),
    rows: rows.slice((page - 1) * limit, page * limit),
    total: rows.length,
    page,
    totalPages: Math.max(Math.ceil(rows.length / limit), 1),
    isAdmin: admin,
    animators,
    unmatched,
    deleteRequests,
  };
}

// ── 3. one entry, as a form ────────────────────────────────────────────
async function getOwnedSubmission(user: JwtPayload, submissionId: string) {
  const sub = await prisma.formSubmission.findUnique({ where: { id: submissionId }, include: { template: true } });
  if (!sub || !["kobo", "google"].includes(sub.template.externalSource || "")) throw new NotFoundError("Submission");
  if (!isAdminUser(user) && sub.animatorUserId !== user.userId) throw new ForbiddenError("This entry is not yours");
  return sub;
}

export async function getHubSubmission(user: JwtPayload, submissionId: string) {
  const sub = await getOwnedSubmission(user, submissionId);
  const data = (sub.data as Record<string, any>) || {};
  const columns = buildColumns(sub.template.schema, [data]);
  const values: Record<string, unknown> = {};
  const shown: Record<string, string> = {};
  for (const col of columns) {
    const raw = rawValue(data, col);
    values[col.key] = col.type === "select_multiple" && typeof raw === "string" ? raw.split(/\s+/).filter(Boolean) : raw ?? "";
    shown[col.key] = display(col, raw);
  }
  const admin = isAdminUser(user);
  const users = admin
    ? await prisma.user.findMany({ where: { isActive: true }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } })
    : [];
  return {
    id: sub.id,
    formId: sub.templateId,
    formName: sub.template.name,
    source: sub.template.externalSource,
    submittedAt: sub.submittedAt,
    animatorName: sub.animatorName || "",
    animatorUserId: sub.animatorUserId,
    syncStatus: sub.koboSyncStatus || "",
    syncError: sub.koboSyncError || "",
    columns,
    values,
    shown,
    isAdmin: admin,
    users,
  };
}

// ── 4. edit (app → Kobo) ───────────────────────────────────────────────
export async function updateHubSubmission(user: JwtPayload, submissionId: string, answers: Record<string, unknown>) {
  const sub = await getOwnedSubmission(user, submissionId);
  if (!answers || typeof answers !== "object") throw new ValidationError("answers required");
  const data: Record<string, any> = { ...((sub.data as Record<string, any>) || {}) };
  const columns = buildColumns(sub.template.schema, [data]);
  const changes: Record<string, string> = {};

  for (const col of columns) {
    if (!(col.key in answers)) continue;
    let v: unknown = answers[col.key];
    if (col.type === "select_multiple") v = Array.isArray(v) ? v.join(" ") : String(v ?? "");
    const next = v == null ? "" : String(v);
    const key = dataKeyFor(data, col.key);
    const prev = data[key] == null ? "" : String(data[key]);
    if (prev === next) continue;
    data[key] = next;
    changes[key] = next;
  }

  if (!Object.keys(changes).length) return { id: sub.id, changed: 0, syncStatus: sub.koboSyncStatus || "" };

  const isKobo = sub.template.externalSource === "kobo" && sub.koboSubmissionId && sub.template.externalId;
  const isGoogle = sub.template.externalSource === "google" && !!sub.externalRef;
  // save in the app first — an edit is never lost, even if Kobo is down
  await prisma.formSubmission.update({
    where: { id: sub.id },
    data: { data: data as Prisma.InputJsonValue, ...(isKobo || isGoogle ? { koboSyncStatus: "pending", koboSyncError: null } : {}) },
  });

  if (isGoogle) {
    try {
      await pushGoogleEdit(sub.templateId, sub.externalRef as string, changes);
      await prisma.formSubmission.update({ where: { id: sub.id }, data: { koboSyncStatus: "synced", koboSyncError: null } });
      return { id: sub.id, changed: Object.keys(changes).length, syncStatus: "synced" };
    } catch (e: any) {
      const msg = String(e?.message || "Google Sheet rejected the edit").slice(0, 300);
      await prisma.formSubmission.update({ where: { id: sub.id }, data: { koboSyncStatus: "failed", koboSyncError: msg } });
      return { id: sub.id, changed: Object.keys(changes).length, syncStatus: "failed", error: msg };
    }
  }
  if (!isKobo) return { id: sub.id, changed: Object.keys(changes).length, syncStatus: "" };

  try {
    await koboClient.patch(`/api/v2/assets/${sub.template.externalId}/data/bulk/`, {
      payload: { submission_ids: [Number(sub.koboSubmissionId)], data: changes },
    });
    await prisma.formSubmission.update({ where: { id: sub.id }, data: { koboSyncStatus: "synced", koboSyncError: null } });
    return { id: sub.id, changed: Object.keys(changes).length, syncStatus: "synced" };
  } catch (e: any) {
    const msg = String(e?.response?.data?.detail || e?.response?.data?.message || e?.message || "Kobo rejected the edit").slice(0, 300);
    await prisma.formSubmission.update({ where: { id: sub.id }, data: { koboSyncStatus: "failed", koboSyncError: msg } });
    return { id: sub.id, changed: Object.keys(changes).length, syncStatus: "failed", error: msg };
  }
}

// retry every edit that has not reached Kobo yet (called by the 15-min job)
export async function retryPendingKoboEdits() {
  const rows = await prisma.formSubmission.findMany({
    where: { koboSyncStatus: { in: ["pending", "failed"] }, koboSubmissionId: { not: null } },
    include: { template: { select: { externalId: true } } },
    take: 200,
  });
  let ok = 0;
  for (const r of rows) {
    if (!r.template.externalId) continue;
    try {
      const data = (r.data as Record<string, any>) || {};
      const editable: Record<string, string> = {};
      for (const [k, v] of Object.entries(data)) {
        if (k.startsWith("_") || typeof v === "object" || ["start", "end", "today"].includes(k) || k.startsWith("meta/") || k.startsWith("formhub/")) continue;
        editable[k] = v == null ? "" : String(v);
      }
      await koboClient.patch(`/api/v2/assets/${r.template.externalId}/data/bulk/`, {
        payload: { submission_ids: [Number(r.koboSubmissionId)], data: editable },
      });
      await prisma.formSubmission.update({ where: { id: r.id }, data: { koboSyncStatus: "synced", koboSyncError: null } });
      ok++;
    } catch {
      /* stays failed, retried next round */
    }
  }
  return ok;
}

// admin: fix a wrong / missing animator match by hand
export async function assignAnimator(user: JwtPayload, submissionId: string, userId: string | null) {
  if (!isAdminUser(user)) throw new ForbiddenError("Only admin can assign");
  const sub = await prisma.formSubmission.findUnique({ where: { id: submissionId }, select: { id: true } });
  if (!sub) throw new NotFoundError("Submission");
  const target = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true } }) : null;
  await prisma.formSubmission.update({
    where: { id: submissionId },
    data: { animatorUserId: target?.id ?? null, ...(target ? { animatorName: target.fullName } : {}) },
  });
  return { id: submissionId };
}

// ── 5. Excel download (all filtered, or only selected rows) ────────────
export async function exportHubXlsx(user: JwtPayload, templateId: string, query: TableQuery, ids?: string[]) {
  const { template, columns, rows } = await filteredRows(user, templateId, query);
  const chosen = ids?.length ? rows.filter((r) => ids.includes(r.id)) : rows;

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Submissions");
  ws.columns = [
    { header: "Submitted on", key: "__when", width: 20 },
    { header: "Animator", key: "__animator", width: 22 },
    ...columns.map((c) => ({ header: c.label, key: c.key, width: Math.min(Math.max(c.label.length + 4, 16), 40) })),
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of chosen) {
    ws.addRow({
      __when: new Date(r.submittedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      __animator: r.animatorName,
      ...r.answers,
    });
  }
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, filename: `${template.name.replace(/[^\p{L}\p{N}]+/gu, "_").slice(0, 40) || "form"}.xlsx` };
}

// ── 5. delete: animator asks, admin accepts ────────────────────────────
export async function requestHubDelete(user: JwtPayload, submissionId: string) {
  const sub = await getOwnedSubmission(user, submissionId);
  await prisma.formSubmission.update({
    where: { id: sub.id },
    data: { deleteRequestedBy: user.userId, deleteRequestedAt: new Date() },
  });
  return { id: sub.id, requested: true };
}

export async function rejectHubDelete(user: JwtPayload, submissionId: string) {
  if (!isAdminUser(user)) throw new ForbiddenError("Admin only");
  await getOwnedSubmission(user, submissionId);
  await prisma.formSubmission.update({
    where: { id: submissionId },
    data: { deleteRequestedBy: null, deleteRequestedAt: null },
  });
  return { id: submissionId, requested: false };
}

// Admin only. Removes the entry from Kobo / the Google Sheet first, then from
// the app — if the other side refuses, nothing is deleted and the reason is shown.
export async function deleteHubSubmission(user: JwtPayload, submissionId: string) {
  if (!isAdminUser(user)) throw new ForbiddenError("Only an admin can delete an entry");
  const sub = await getOwnedSubmission(user, submissionId);
  const src = sub.template.externalSource;
  try {
    if (src === "kobo" && sub.koboSubmissionId && sub.template.externalId) {
      await koboClient.delete(`/api/v2/assets/${sub.template.externalId}/data/${sub.koboSubmissionId}/`);
    } else if (src === "google" && sub.externalRef) {
      await deleteGoogleRow(sub.templateId, sub.externalRef);
    }
  } catch (e: any) {
    if (e?.response?.status !== 404) {
      const msg = String(e?.response?.data?.detail || e?.message || "unknown error").slice(0, 250);
      throw new ValidationError(`Could not delete in ${src === "kobo" ? "Kobo" : "Google Sheet"} (${msg}). Nothing was deleted.`);
    }
  }
  await prisma.formSubmission.delete({ where: { id: sub.id } });
  return { id: sub.id, deleted: true };
}
