import type { Request, Response, NextFunction } from "express";
import type { JwtPayload } from "../lib/auth.js";
import { hasAnyRole } from "../lib/auth.js";
import { ForbiddenError } from "../lib/errors.js";
import {
  assignAnimator,
  deleteHubSubmission,
  rejectHubDelete,
  requestHubDelete,
  exportHubXlsx,
  getHubSubmission,
  getHubTable,
  listHubForms,
  updateHubSubmission,
} from "../services/formHubService.js";
import { addGoogleForm, googleInfo, syncAllGoogleForms } from "../services/googleFormsService.js";
import { rematchAnimators, syncAllKoboSubmissions, syncKoboForms } from "../services/kobo.service.js";

type Req = Request & { user?: JwtPayload };
const u = (req: Request) => (req as Req).user!;
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };

const queryOf = (req: Request) => ({
  month: str(req.query.month),
  from: str(req.query.from),
  to: str(req.query.to),
  animator: str(req.query.animator),
  q: str(req.query.q),
  requests: str(req.query.requests),
  page: Number(req.query.page) || 1,
  limit: Number(req.query.limit) || 30,
});

export const listFormsCtl = wrap(async (req, res) => res.json({ forms: await listHubForms(u(req)) }));
export const tableCtl = wrap(async (req, res) => res.json(await getHubTable(u(req), String(req.params.formId), queryOf(req))));
export const detailCtl = wrap(async (req, res) => res.json(await getHubSubmission(u(req), String(req.params.sid))));
export const updateCtl = wrap(async (req, res) =>
  res.json(await updateHubSubmission(u(req), String(req.params.sid), (req.body?.answers ?? {}) as Record<string, unknown>)),
);
export const assignCtl = wrap(async (req, res) =>
  res.json(await assignAnimator(u(req), String(req.params.sid), req.body?.userId ? String(req.body.userId) : null)),
);
export const exportCtl = wrap(async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const { buffer, filename } = await exportHubXlsx(
    u(req),
    String(req.params.formId),
    {
      month: str(b.month),
      from: str(b.from),
      to: str(b.to),
      animator: str(b.animator),
      q: str(b.q),
    },
    Array.isArray(b.ids) ? (b.ids as unknown[]).map(String) : undefined,
  );
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
});
export const syncCtl = wrap(async (req, res) => {
  const user = u(req);
  if (!hasAnyRole(user, ["super_admin", "tech_admin", "center_admin"])) throw new ForbiddenError("Admin only");
  try {
    await syncKoboForms(user.userId);
    const r = await syncAllKoboSubmissions();
    const m = await rematchAnimators();
    let g = { added: 0, forms: 0 };
    try {
      g = await syncAllGoogleForms();
    } catch {
      /* google is optional */
    }
    res.json({ success: true, newSubmissions: r.count + g.added, forms: r.forms + g.forms, rematched: m.changed });
  } catch (e) {
    // show the real reason on screen instead of a generic failure
    res.json({ success: false, message: e instanceof Error ? e.message : "Sync failed" });
  }
});

export const addGoogleCtl = wrap(async (req, res) => {
  const user = u(req);
  if (!hasAnyRole(user, ["super_admin", "tech_admin", "center_admin"])) throw new ForbiddenError("Admin only");
  const b = (req.body || {}) as Record<string, unknown>;
  const r = await addGoogleForm(user.userId, {
    name: String(b.name ?? ""),
    sheetUrl: String(b.sheetUrl ?? ""),
    fillLink: b.fillLink ? String(b.fillLink) : "",
  });
  res.json({ success: true, ...r });
});

export const googleInfoCtl = wrap(async (req, res) => {
  const user = u(req);
  if (!hasAnyRole(user, ["super_admin", "tech_admin", "center_admin"])) throw new ForbiddenError("Admin only");
  res.json(googleInfo());
});

export const requestDeleteCtl = wrap(async (req, res) => res.json(await requestHubDelete(u(req), String(req.params.sid))));
export const rejectDeleteCtl = wrap(async (req, res) => res.json(await rejectHubDelete(u(req), String(req.params.sid))));
export const deleteCtl = wrap(async (req, res) => res.json(await deleteHubSubmission(u(req), String(req.params.sid))));
