import type { NextFunction, Request, Response } from 'express';
import type { JwtPayload } from '../lib/auth.js';
import { ForbiddenError } from '../lib/errors.js';
import { previewTeacherTransfer, transferStudentsToTeacher } from '../services/teacherTransferService.js';

type AuthReq = Request & { user?: JwtPayload };

const pick = (b: Record<string, unknown>) => ({
  fromTeacherId: String(b.fromTeacherId || ''),
  toTeacherId: b.toTeacherId ? String(b.toTeacherId) : undefined,
  centerId: b.centerId ? String(b.centerId) : undefined,
  programId: b.programId ? String(b.programId) : undefined,
  standard: b.standard ? String(b.standard) : undefined,
});

export async function previewTransferController(req: Request, res: Response, next: NextFunction) {
  try {
    const user = (req as AuthReq).user;
    if (!user) throw new ForbiddenError('Login required');
    return res.status(200).json(await previewTeacherTransfer(user, pick(req.body || {})));
  } catch (err) {
    return next(err);
  }
}

export async function transferStudentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const user = (req as AuthReq).user;
    if (!user) throw new ForbiddenError('Login required');
    return res.status(200).json(await transferStudentsToTeacher(user, pick(req.body || {})));
  } catch (err) {
    return next(err);
  }
}
