import axios from "axios";
import prisma from "../lib/prisma.js";
import { matchAnimator, isAnimatorField } from "../lib/animatorMatch.js";

const KOBO_API_URL = process.env.KOBO_API_URL || "https://kf.kobotoolbox.org";
const KOBO_API_TOKEN = process.env.KOBO_API_TOKEN || "mock_token_for_dev";

export const koboClient = axios.create({
  baseURL: KOBO_API_URL,
  headers: {
    Authorization: `Token ${KOBO_API_TOKEN}`,
  },
});

const labelOf = (l: unknown, fallback = ""): string => {
  if (Array.isArray(l)) return String(l.find((x) => x) ?? fallback);
  if (typeof l === "string") return l;
  return fallback;
};

export async function syncKoboForms(userId: string) {
  try {
    const res = await koboClient.get("/api/v2/assets/?asset_type=survey");
    const assets = res.data.results;
    let syncedCount = 0;

    for (const asset of assets) {
      if (asset.asset_type !== "survey") continue;

      let enketoUrl: string | null = null;
      let content: any = asset.content;
      try {
        // The list endpoint does not include the form content — the detail does.
        const deployRes = await koboClient.get(`/api/v2/assets/${asset.uid}/`);
        const links = deployRes.data.deployment__links;
        enketoUrl = links?.url || links?.offline_url || null;
        content = deployRes.data.content || content;
      } catch {
        enketoUrl = null;
      }

      // Questions (with their choice lists) so submissions can be shown as
      // readable "question → answer" instead of raw technical keys.
      const choices: Record<string, { name: string; label: string }[]> = {};
      for (const c of content?.choices ?? []) {
        const list = String(c.list_name ?? "");
        if (!list) continue;
        (choices[list] ||= []).push({ name: String(c.name), label: labelOf(c.label, String(c.name)) });
      }
      const schema: { fields: any[]; choices: typeof choices } = { fields: [], choices };
      if (content?.survey) {
        schema.fields = content.survey
          .filter((q: any) => q.type && !String(q.type).startsWith("end"))
          .map((q: any) => {
            const t = String(q.type || "");
            const [base, listName] = t.split(/\s+/);
            return {
              name: q.$autoname || q.name,
              label: labelOf(q.label, q.name),
              type: base,
              listName: q.select_from_list_name || listName || undefined,
              required: q.required === true || q.required === "true",
            };
          });
      }

      await prisma.formTemplate.upsert({
        where: { externalId: asset.uid },
        update: {
          name: asset.name,
          description: enketoUrl || asset.settings?.description || "Synced from KoboToolbox",
          schema: schema as any,
        },
        create: {
          name: asset.name,
          description: enketoUrl || asset.settings?.description || "Synced from KoboToolbox",
          formType: "kobo_survey",
          targetEntity: "general",
          schema: schema as any,
          createdBy: userId,
          externalSource: "kobo",
          externalId: asset.uid,
          isPublished: true,
        },
      });
      syncedCount++;
    }
    return { success: true, count: syncedCount };
  } catch (error: any) {
    console.error("Failed to sync Kobo forms:", error?.response?.data || error.message);
    const status = error?.response?.status;
    const hint =
      status === 401 || status === 403
        ? "Kobo rejected the API token — check KOBO_API_TOKEN in backend/.env (local) or Render Environment."
        : !process.env.KOBO_API_TOKEN
          ? "KOBO_API_TOKEN is not set on this server."
          : error?.message || "unknown error";
    throw new Error(`Kobo forms sync failed${status ? ` (${status})` : ""}: ${hint}`);
  }
}

// Value of the animator/staff question in a submission (translated to the
// choice label when the question is a select).
function animatorNameOf(schema: any, data: Record<string, any>): string {
  const fields: any[] = schema?.fields ?? [];
  const f = fields.find(isAnimatorField);
  let raw: unknown;
  if (f) {
    const key = Object.keys(data).find((k) => k === f.name || k.endsWith("/" + f.name));
    raw = key ? data[key] : undefined;
    if (raw != null && f.listName) {
      const hit = (schema?.choices?.[f.listName] ?? []).find((c: any) => c.name === String(raw));
      if (hit) raw = hit.label;
    }
  } else {
    // schema unknown: look for a key that looks like an animator question
    const key = Object.keys(data).find((k) => isAnimatorField({ name: k }));
    raw = key ? data[key] : undefined;
  }
  return raw == null ? "" : String(raw).trim();
}

export async function syncKoboSubmissions(
  templateId: string,
  assetUid: string,
  userId: string,
  defaultCenterId: string,
) {
  try {
    const template = await prisma.formTemplate.findUnique({ where: { id: templateId }, select: { schema: true } });
    const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, fullName: true } });

    // follow Kobo pagination
    const submissions: any[] = [];
    let url: string | null = `/api/v2/assets/${assetUid}/data/?limit=1000`;
    while (url) {
      const res: any = await koboClient.get(url);
      submissions.push(...(res.data.results ?? []));
      const next: string | null = res.data.next ?? null;
      url = next ? next.replace(KOBO_API_URL, "") : null;
    }

    let syncedCount = 0;
    for (const sub of submissions) {
      const koboId = String(sub._id);
      const animatorName = animatorNameOf(template?.schema, sub);
      const matched = animatorName ? matchAnimator(animatorName, users) : null;

      const existing = await prisma.formSubmission.findFirst({ where: { koboSubmissionId: koboId } });

      if (existing) {
        // Keep the app in step with Kobo, but never overwrite an edit that
        // hasn't reached Kobo yet.
        const safe = existing.koboSyncStatus !== "pending" && existing.koboSyncStatus !== "failed";
        await prisma.formSubmission.update({
          where: { id: existing.id },
          data: {
            ...(safe ? { data: sub, koboSyncStatus: "synced", koboSyncError: null } : {}),
            animatorName: animatorName || existing.animatorName,
            animatorUserId: matched?.id ?? existing.animatorUserId,
          },
        });
        continue;
      }

      const studentId = sub.student_id || sub.studentId || null;
      const centerId = sub.center_id || sub.centerId || defaultCenterId;

      await prisma.formSubmission.create({
        data: {
          templateId,
          centerId,
          studentId: studentId && studentId.length === 36 ? studentId : null,
          submittedBy: userId,
          submittedAt: sub._submission_time ? new Date(sub._submission_time) : new Date(),
          data: sub,
          koboSubmissionId: koboId,
          animatorName: animatorName || null,
          animatorUserId: matched?.id ?? null,
          koboSyncStatus: "synced",
        },
      });
      syncedCount++;
    }

    return { success: true, count: syncedCount };
  } catch (error: any) {
    console.error("Failed to sync Kobo submissions:", error?.response?.data || error.message);
    throw new Error("Failed to fetch submissions from KoboToolbox");
  }
}

// Sync every Kobo form's submissions (used by the 15-minute job and the
// "Sync now" button). Returns how many new submissions arrived.
export async function syncAllKoboSubmissions() {
  const admin = await prisma.user.findFirst({
    where: { role: "super_admin", isActive: true },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  const center = await prisma.center.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin || !center) return { count: 0, forms: 0 };

  const templates = await prisma.formTemplate.findMany({
    where: { externalSource: "kobo", isActive: true },
    select: { id: true, externalId: true },
  });
  let count = 0;
  for (const t of templates) {
    if (!t.externalId) continue;
    try {
      const r = await syncKoboSubmissions(t.id, t.externalId, admin.id, center.id);
      count += r.count;
    } catch (e) {
      console.error("Kobo submission sync failed for", t.externalId);
    }
  }
  return { count, forms: templates.length };
}

// Re-run animator matching on every stored submission (after a user is
// added / renamed). Cheap, no Kobo calls.
export async function rematchAnimators() {
  const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, fullName: true } });
  const rows = await prisma.formSubmission.findMany({
    where: { animatorName: { not: null } },
    select: { id: true, animatorName: true, animatorUserId: true },
  });
  let changed = 0;
  for (const r of rows) {
    const m = matchAnimator(r.animatorName || "", users);
    if ((m?.id ?? null) !== r.animatorUserId) {
      await prisma.formSubmission.update({ where: { id: r.id }, data: { animatorUserId: m?.id ?? null } });
      changed++;
    }
  }
  return { checked: rows.length, changed };
}
