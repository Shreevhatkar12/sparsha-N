import prisma from "../lib/prisma.js";
import { getSheetsApi, getServiceAccountEmail } from "../lib/googleSheets.js";
import { matchAnimator, isAnimatorField } from "../lib/animatorMatch.js";
import { ValidationError } from "../lib/errors.js";

// ----------------------------------------------------------------------
// GOOGLE FORMS → Forms Hub.
// A Google Form saves its answers in a linked Google Sheet (first row =
// questions, column A = Timestamp). We read that Sheet with the same
// service account used for the backup, so the person only has to share the
// Sheet with it. Questions added later in the Google Form appear as new
// columns automatically; edits made in the app are written back into the
// Sheet cells.
// ----------------------------------------------------------------------

export function sheetIdFromUrl(input: string): string | null {
  const m = input.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{25,}$/.test(input.trim()) ? input.trim() : null;
}

const quote = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

function colLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function tzOffsetMin(tz: string, atUtcMs: number): number {
  try {
    const f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const p = Object.fromEntries(f.formatToParts(new Date(atUtcMs)).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - atUtcMs) / 60000;
  } catch {
    return 330;
  }
}

// Google serial date (days since 1899-12-30, in the sheet's time zone) → real Date
function serialToDate(serial: number, tz: string): Date {
  const wall = Math.round((serial - 25569) * 86400000);
  return new Date(wall - tzOffsetMin(tz, wall) * 60000);
}

type SheetInfo = { tab: string; tz: string };

async function openSheet(sheetId: string): Promise<SheetInfo> {
  const sheets = await getSheetsApi();
  try {
    const meta = await sheets.spreadsheets.get({
      spreadsheetId: sheetId,
      fields: "properties.timeZone,sheets.properties.title",
    });
    const titles = (meta.data.sheets ?? []).map((s) => s.properties?.title || "").filter(Boolean);
    const tab = titles.find((t) => /^form responses/i.test(t)) || titles[0];
    if (!tab) throw new ValidationError("This Google Sheet has no tabs.");
    return { tab, tz: meta.data.properties?.timeZone || "Asia/Kolkata" };
  } catch (e: any) {
    if (e instanceof ValidationError) throw e;
    const status = e?.code || e?.response?.status;
    if (status === 403 || status === 404) {
      throw new ValidationError(
        `Cannot open this Google Sheet. Share it with ${getServiceAccountEmail() ?? "the service account"} as Editor, then try again.`,
      );
    }
    throw new ValidationError(`Google Sheets error: ${e?.message || "unknown"}`);
  }
}

type SheetRow = { ref: string; serial: number | null; cells: string[] };

async function readSheet(sheetId: string, info: SheetInfo) {
  const sheets = await getSheetsApi();
  const [formatted, serials] = await Promise.all([
    sheets.spreadsheets.values.get({ spreadsheetId: sheetId, range: `${quote(info.tab)}!A1:ZZ`, valueRenderOption: "FORMATTED_VALUE" }),
    sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `${quote(info.tab)}!A1:A`,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    }),
  ]);
  const values = (formatted.data.values ?? []) as unknown[][];
  const serialCol = (serials.data.values ?? []) as unknown[][];
  const rawHeaders = (values[0] ?? []).map((h) => String(h ?? "").trim());

  // unique, non-empty headers (a duplicate question title gets " (2)")
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h, i) => {
    const base = h || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });

  const dup = new Map<string, number>();
  const rows: SheetRow[] = [];
  for (let r = 1; r < values.length; r++) {
    const cells = headers.map((_, c) => String(values[r]?.[c] ?? ""));
    if (cells.every((c) => !c.trim())) continue;
    const rawSerial = serialCol[r]?.[0];
    const serial = typeof rawSerial === "number" ? rawSerial : null;
    const key = serial !== null ? String(serial) : `row${r + 1}:${cells[0]}`;
    const n = (dup.get(key) ?? 0) + 1;
    dup.set(key, n);
    rows.push({ ref: `${key}#${n}`, serial, cells });
  }
  return { headers, rows };
}

const toFields = (headers: string[]) =>
  headers.slice(1).map((h) => ({ name: h, label: h, type: "text" }));

async function defaults() {
  const admin = await prisma.user.findFirst({
    where: { role: "super_admin", isActive: true },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  const center = await prisma.center.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  return { adminId: admin?.id, centerId: center?.id };
}

export async function syncGoogleTemplate(templateId: string) {
  const t = await prisma.formTemplate.findUnique({ where: { id: templateId } });
  const meta = (t?.schema as any)?.meta;
  if (!t || t.externalSource !== "google" || !meta?.sheetId) return { added: 0, updated: 0 };

  const info: SheetInfo = { tab: meta.tab, tz: meta.tz || "Asia/Kolkata" };
  const { headers, rows } = await readSheet(meta.sheetId, info);
  const fields = toFields(headers);

  // questions added later in the Google Form show up here automatically
  await prisma.formTemplate.update({
    where: { id: t.id },
    data: { schema: { fields, meta } as any },
  });

  const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, fullName: true, email: true } });
  const animatorIdx = fields.findIndex((f) => isAnimatorField(f)) + 1; // +1: column A is the Timestamp
  const emailIdx = headers.findIndex((h, i) => i > 0 && /e-?mail/i.test(h));
  const { adminId, centerId } = await defaults();
  if (!adminId || !centerId) return { added: 0, updated: 0 };

  const existing = await prisma.formSubmission.findMany({
    where: { templateId: t.id },
    select: { id: true, externalRef: true, data: true, koboSyncStatus: true, animatorUserId: true },
  });
  const byRef = new Map(existing.map((e) => [e.externalRef, e]));

  const toCreate: any[] = [];
  let updated = 0;
  for (const row of rows) {
    const data: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (i > 0) data[h] = row.cells[i];
    });

    let animatorName = animatorIdx > 0 ? row.cells[animatorIdx].trim() : "";
    let matched = animatorName ? matchAnimator(animatorName, users) : null;
    if (!matched && emailIdx > 0 && row.cells[emailIdx]) {
      const em = row.cells[emailIdx].trim().toLowerCase();
      const u = users.find((x) => x.email.toLowerCase() === em);
      if (u) {
        matched = { id: u.id, fullName: u.fullName };
        animatorName = animatorName || u.fullName;
      }
    }

    const submittedAt = row.serial !== null ? serialToDate(row.serial, info.tz) : new Date();
    const ex = byRef.get(row.ref);
    if (ex) {
      const safe = ex.koboSyncStatus !== "pending" && ex.koboSyncStatus !== "failed";
      const sameData = JSON.stringify(ex.data) === JSON.stringify(data);
      const sameAnimator = (matched?.id ?? null) === ex.animatorUserId || !matched;
      if ((safe && !sameData) || !sameAnimator) {
        await prisma.formSubmission.update({
          where: { id: ex.id },
          data: {
            ...(safe && !sameData ? { data, koboSyncStatus: "synced", koboSyncError: null } : {}),
            ...(matched ? { animatorUserId: matched.id, animatorName: animatorName || matched.fullName } : {}),
          },
        });
        updated++;
      }
      continue;
    }
    toCreate.push({
      templateId: t.id,
      centerId,
      submittedBy: adminId,
      submittedAt,
      data,
      externalRef: row.ref,
      animatorName: animatorName || null,
      animatorUserId: matched?.id ?? null,
      koboSyncStatus: "synced",
    });
  }
  for (let i = 0; i < toCreate.length; i += 500) {
    await prisma.formSubmission.createMany({ data: toCreate.slice(i, i + 500) });
  }
  return { added: toCreate.length, updated };
}

export async function syncAllGoogleForms() {
  const list = await prisma.formTemplate.findMany({
    where: { externalSource: "google", isActive: true },
    select: { id: true },
  });
  let added = 0;
  for (const t of list) {
    try {
      added += (await syncGoogleTemplate(t.id)).added;
    } catch (e) {
      console.error("Google form sync failed for", t.id, (e as Error).message);
    }
  }
  return { added, forms: list.length };
}

export async function addGoogleForm(userId: string, input: { name: string; sheetUrl: string; fillLink?: string }) {
  const name = (input.name || "").trim();
  if (name.length < 2) throw new ValidationError("Form name is required");
  const sheetId = sheetIdFromUrl(input.sheetUrl || "");
  if (!sheetId) throw new ValidationError("That does not look like a Google Sheet link");
  const fillLink = (input.fillLink || "").trim();
  if (fillLink && !/^https?:\/\//i.test(fillLink)) throw new ValidationError("Form link must start with https://");

  const dup = await prisma.formTemplate.findFirst({ where: { externalId: sheetId } });
  if (dup) throw new ValidationError("This Google Sheet is already added");

  const info = await openSheet(sheetId);
  const { headers } = await readSheet(sheetId, info);
  if (headers.length < 2) throw new ValidationError("The Sheet's first row should contain the form questions");

  const t = await prisma.formTemplate.create({
    data: {
      name,
      description: fillLink || "Google Form",
      formType: "google_survey",
      targetEntity: "general",
      schema: { fields: toFields(headers), meta: { sheetId, tab: info.tab, tz: info.tz, fillLink: fillLink || null } } as any,
      createdBy: userId,
      externalSource: "google",
      externalId: sheetId,
      isPublished: true,
    },
  });
  const r = await syncGoogleTemplate(t.id);
  return { id: t.id, entries: r.added, questions: headers.length - 1 };
}

// Write edited answers back into the Sheet row (found by its Timestamp).
export async function pushGoogleEdit(templateId: string, ref: string, changes: Record<string, string>) {
  const t = await prisma.formTemplate.findUnique({ where: { id: templateId } });
  const meta = (t?.schema as any)?.meta;
  if (!t || !meta?.sheetId) throw new Error("Google form is not configured");
  const info: SheetInfo = { tab: meta.tab, tz: meta.tz || "Asia/Kolkata" };
  const { headers, rows } = await readSheet(meta.sheetId, info);
  const target = rows.find((r) => r.ref === ref);
  if (!target) throw new Error("Row not found in the Google Sheet (was it moved or deleted?)");

  // row number = position of this entry in the sheet again
  const sheets = await getSheetsApi();
  const colA = await sheets.spreadsheets.values.get({
    spreadsheetId: meta.sheetId,
    range: `${quote(info.tab)}!A1:A`,
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "SERIAL_NUMBER",
  });
  const col = (colA.data.values ?? []) as unknown[][];
  const [serialStr, nth] = ref.split("#");
  let seen = 0;
  let rowNumber = -1;
  for (let i = 1; i < col.length; i++) {
    const v = col[i]?.[0];
    if (v !== undefined && v !== "" && String(v) === serialStr) {
      seen++;
      if (seen === Number(nth)) {
        rowNumber = i + 1;
        break;
      }
    }
  }
  if (rowNumber < 0) throw new Error("Row not found in the Google Sheet");

  const data = Object.entries(changes)
    .map(([h, v]) => ({ idx: headers.indexOf(h), v }))
    .filter((x) => x.idx > 0)
    .map((x) => ({ range: `${quote(info.tab)}!${colLetter(x.idx)}${rowNumber}`, values: [[x.v]] }));
  if (!data.length) return;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: meta.sheetId,
    requestBody: { valueInputOption: "RAW", data },
  });
}

export function googleInfo() {
  return { serviceAccountEmail: getServiceAccountEmail() };
}

// Remove the entry's row from the Google Sheet (row is found by its Timestamp).
export async function deleteGoogleRow(templateId: string, ref: string) {
  const t = await prisma.formTemplate.findUnique({ where: { id: templateId } });
  const meta = (t?.schema as any)?.meta;
  if (!t || !meta?.sheetId) throw new Error("Google form is not configured");
  const sheets = await getSheetsApi();
  const colA = await sheets.spreadsheets.values.get({
    spreadsheetId: meta.sheetId,
    range: `${quote(meta.tab)}!A1:A`,
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "SERIAL_NUMBER",
  });
  const col = (colA.data.values ?? []) as unknown[][];
  const [serialStr, nth] = ref.split("#");
  let seen = 0;
  let rowNumber = -1;
  for (let i = 1; i < col.length; i++) {
    const v = col[i]?.[0];
    if (v !== undefined && v !== "" && String(v) === serialStr) {
      seen++;
      if (seen === Number(nth)) {
        rowNumber = i + 1;
        break;
      }
    }
  }
  if (rowNumber < 0) return; // already gone from the Sheet

  const book = await sheets.spreadsheets.get({ spreadsheetId: meta.sheetId, fields: "sheets.properties(sheetId,title)" });
  const gid = (book.data.sheets ?? []).find((x) => x.properties?.title === meta.tab)?.properties?.sheetId;
  if (gid === undefined || gid === null) throw new Error("Sheet tab not found");
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: meta.sheetId,
    requestBody: {
      requests: [{ deleteDimension: { range: { sheetId: gid, dimension: "ROWS", startIndex: rowNumber - 1, endIndex: rowNumber } } }],
    },
  });

  // entries with the same timestamp that sat below it move up one place
  const same = await prisma.formSubmission.findMany({
    where: { templateId, externalRef: { startsWith: `${serialStr}#` } },
    select: { id: true, externalRef: true },
  });
  for (const r of same) {
    const k = Number(String(r.externalRef).split("#")[1]);
    if (k > Number(nth)) {
      await prisma.formSubmission.update({ where: { id: r.id }, data: { externalRef: `${serialStr}#${k - 1}` } });
    }
  }
}
