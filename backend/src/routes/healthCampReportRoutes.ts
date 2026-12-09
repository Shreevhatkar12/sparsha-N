import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireAuth, hasAnyRole } from '../lib/auth.js';
import type { JwtPayload } from '../lib/auth.js';
import { getHealthCampReport } from '../services/healthCampReportService.js';

const healthCampReportRoutes = Router();
healthCampReportRoutes.use(requireAuth);

healthCampReportRoutes.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as Request & { user?: JwtPayload }).user!;
    // Only admins and Sehat coordinators see every center; everyone else
    // (e.g. Field Supervisor) is limited to their assigned centers.
    const seesAll = hasAnyRole(user, ['super_admin', 'tech_admin', 'sehat']);
    const scope = seesAll ? undefined : user.centerIds ?? [];
    return res.status(200).json(await getHealthCampReport(req.query as Record<string, unknown>, scope));
  } catch (error) {
    return next(error);
  }
});

export default healthCampReportRoutes;
