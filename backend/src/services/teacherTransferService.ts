import prisma from '../lib/prisma.js';
import type { JwtPayload } from '../lib/auth.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import { getDropoutProgramId } from './swayamService.js';

// When a teacher leaves a class, an admin moves her students to the new
// teacher. Students are "owned" by the teacher who added them (createdById),
// so a transfer = change that owner + keep a record of who it was before.
const ACTION = 'student_teacher_transfer';
const ADMIN_ROLES = ['super_admin', 'tech_admin', 'center_admin'];

export interface TransferFilters {
  fromTeacherId: string;
  toTeacherId?: string;
  centerId?: string;
  programId?: string;
  standard?: string;
}

function assertAdmin(user: JwtPayload) {
  if (!ADMIN_ROLES.includes(user.role)) throw new ForbiddenError('Only admins can transfer students');
}

async function findStudents(user: JwtPayload, f: TransferFilters) {
  if (!f.fromTeacherId) throw new ValidationError('Select the current teacher');
  const where: Record<string, unknown> = {
    isActive: true,
    createdById: f.fromTeacherId,
    programId: f.programId ? f.programId : { not: await getDropoutProgramId() },
  };
  if (f.centerId) where.centerId = f.centerId;
  if (f.standard) where.standard = f.standard;
  if (user.role === 'center_admin') {
    const mine = user.centerIds ?? [];
    where.centerId = f.centerId && mine.includes(f.centerId) ? f.centerId : { in: mine };
  }
  return prisma.student.findMany({
    where: where as never,
    select: {
      id: true,
      fullName: true,
      standard: true,
      centerId: true,
      programId: true,
      center: { select: { name: true } },
      program: { select: { name: true } },
    },
    orderBy: { fullName: 'asc' },
  });
}

export async function previewTeacherTransfer(user: JwtPayload, f: TransferFilters) {
  assertAdmin(user);
  const students = await findStudents(user, f);
  return {
    count: students.length,
    sample: students.slice(0, 8).map((s) => ({
      name: s.fullName,
      standard: s.standard || '',
      center: s.center?.name || '',
      program: s.program?.name || '',
    })),
  };
}

export async function transferStudentsToTeacher(user: JwtPayload, f: TransferFilters) {
  assertAdmin(user);
  if (!f.toTeacherId) throw new ValidationError('Select the new teacher');
  if (f.toTeacherId === f.fromTeacherId) throw new ValidationError('New teacher must be different');

  const [fromT, toT] = await Promise.all([
    prisma.user.findUnique({ where: { id: f.fromTeacherId }, select: { id: true, fullName: true } }),
    prisma.user.findUnique({ where: { id: f.toTeacherId }, select: { id: true, fullName: true, isActive: true } }),
  ]);
  if (!fromT) throw new NotFoundError('Current teacher');
  if (!toT || !toT.isActive) throw new NotFoundError('New teacher');

  const students = await findStudents(user, f);
  if (students.length === 0) throw new ValidationError('No students found to transfer');

  // The new teacher must be able to see these centers/programs.
  const today = new Date();
  const existing = await prisma.userCenterAssignment.findMany({
    where: { userId: toT.id, OR: [{ validUntil: null }, { validUntil: { gte: today } }] },
    select: { centerId: true, programId: true },
  });
  const need = new Map<string, { centerId: string; programId: string | null }>();
  for (const s of students) {
    const covered = existing.some((a) => a.centerId === s.centerId && (!a.programId || a.programId === s.programId));
    if (!covered) need.set(`${s.centerId}|${s.programId}`, { centerId: s.centerId, programId: s.programId });
  }

  const ids = students.map((s) => s.id);
  await prisma.$transaction([
    prisma.student.updateMany({ where: { id: { in: ids } }, data: { createdById: toT.id } }),
    ...(need.size
      ? [prisma.userCenterAssignment.createMany({
          data: [...need.values()].map((n) => ({
            userId: toT.id,
            centerId: n.centerId,
            programId: n.programId,
            createdBy: user.userId,
          })),
        })]
      : []),
    prisma.auditLog.createMany({
      data: ids.map((id) => ({
        userId: user.userId,
        action: ACTION,
        tableName: 'student',
        recordId: id,
        oldData: { teacherId: fromT.id, teacherName: fromT.fullName },
        newData: { teacherId: toT.id, teacherName: toT.fullName },
      })),
    }),
  ]);
  return { moved: ids.length, from: fromT.fullName, to: toT.fullName };
}

// Adds "previousTeacher" ({ name, date }) to each student that was moved
// between teachers — most recent transfer wins.
export async function withPreviousTeacher<T extends { id: string }>(
  list: T[],
): Promise<Array<T & { previousTeacher: { name: string; date: string } | null }>> {
  if (list.length === 0) return [];
  const logs = await prisma.auditLog.findMany({
    where: { action: ACTION, recordId: { in: list.map((s) => s.id) } },
    orderBy: { createdAt: 'desc' },
    select: { recordId: true, createdAt: true, oldData: true },
  });
  const map = new Map<string, { name: string; date: string }>();
  for (const l of logs) {
    if (!l.recordId || map.has(l.recordId)) continue;
    const o = (l.oldData || {}) as Record<string, unknown>;
    if (typeof o.teacherName === 'string') map.set(l.recordId, { name: o.teacherName, date: l.createdAt.toISOString() });
  }
  return list.map((s) => ({ ...s, previousTeacher: map.get(s.id) ?? null }));
}
