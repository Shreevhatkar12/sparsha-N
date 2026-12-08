import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireAuth } from '../lib/auth.js';
import { getHealthCampReport } from '../services/healthCampReportService.js';

const healthCampReportRoutes = Router();
healthCampReportRoutes.use(requireAuth);

healthCampReportRoutes.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    return res.status(200).json(await getHealthCampReport(req.query as Record<string, unknown>));
  } catch (error) {
    return next(error);
  }
});

export default healthCampReportRoutes;
