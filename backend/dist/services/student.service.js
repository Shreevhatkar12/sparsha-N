import prisma from '../lib/prisma.js';
import { z } from "zod";
import { hasAnyRole, hasRole } from '../lib/auth.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
const phone10Digit = z
    .string()
    .optional()
    .nullable()
    .refine((val) => !val || /^\d{10}$/.test(val), "Guardian phone must be exactly 10 digits");
const studentCreateSchema = z.object({
    fullName: z.string().min(1, "Name is required"),
    dob: z
        .string()
        .optional()
        .nullable()
        .transform((val) => (val === "" ? null : val))
        .refine((val) => !val || !Number.isNaN(Date.parse(val)), "Invalid date format"),
    // Gender is mandatory everywhere so male/female counts are always correct.
    gender: z.enum(["male", "female", "other"], { message: "Gender is required (Male / Female / Other)" }),
    guardianName: z.string().optional().nullable(),
    guardianPhone: phone10Digit,
    centerId: z.string().uuid("Invalid Center ID"),
    programId: z.string().uuid("Invalid Program ID"),
    rollNumber: z.string().optional().nullable(),
    standard: z.string().optional().nullable(),
    aadharNumber: z.string().optional().nullable(),
});
const studentUpdateSchema = z.object({
    fullName: z.string().min(1).optional(),
    rollNumber: z.string().optional().nullable(),
    dob: z
        .string()
        .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date")
        .optional(),
    gender: z.enum(["male", "female", "other"]).optional(),
    guardianName: z.string().optional(),
    guardianPhone: phone10Digit,
    standard: z.string().optional().nullable(),
    aadharNumber: z.string().optional().nullable(),
}).passthrough();
/**
 * SCOPED WHERE: The core of the data visibility logic.
 * Ensures users only see students they are authorized to see.
 */
const scopedWhere = (user, otherConditions = {}) => {
    const baseFilter = { isActive: true };
    const effectiveUserId = user.userId;
    // super_admin & tech_admin → NO restrictions, see everything globally
    // center_admin → see everything in their centers
    // teachers → ONLY the students they registered themselves (createdById)
    // supervisor = Swayam 2 coordinator: a program-level role, not center-limited.
    // Multi-role users get the union of their roles' access.
    if (!hasAnyRole(user, ['super_admin', 'tech_admin', 'supervisor'])) {
        baseFilter.centerId = { in: user.centerIds || [] };
    }
    if (hasRole(user, 'teacher')) {
        baseFilter.createdById = effectiveUserId;
    }
    return {
        ...baseFilter,
        ...otherConditions,
    };
};
/* ─────────────────────────────────────────
   STUDENTS
───────────────────────────────────────── */
export const createStudent = async (user, data) => {
    const parsed = studentCreateSchema.safeParse(data);
    if (!parsed.success) {
        throw new ValidationError("Invalid student payload", parsed.error.flatten());
    }
    const payload = data;
    console.log("CREATE PAYLOAD:", JSON.stringify(payload));
    // Authorization check for center assignment
    if (!hasAnyRole(user, ['super_admin', 'tech_admin'])) {
        const isAssigned = user.centerIds?.includes(payload.centerId);
        if (!isAssigned) {
            throw new ForbiddenError("You are not authorized to register students for this center.");
        }
    }
    return prisma.student.create({
        data: {
            fullName: payload.fullName,
            centerId: payload.centerId,
            programId: payload.programId,
            createdById: user.userId,
            gender: payload.gender || null,
            guardianName: payload.guardianName || null,
            guardianPhone: payload.guardianPhone || null,
            dob: payload.dob ? new Date(payload.dob) : null,
            rollNumber: payload.rollNumber || null,
            standard: payload.standard || null,
            aadharNumber: payload.aadharNumber || null,
        },
        include: {
            center: true,
            program: true,
        },
    });
};
// Canonical ordering for the "standard / class" field so a Std sort reads
// KG → 1st → 2nd → … → 12th instead of alphabetical ("10th" before "2nd").
const STANDARD_ORDER = [
    'nursery', 'jr kg', 'sr kg', 'kg',
    '1st', '2nd', '3rd', '4th', '5th', '6th',
    '7th', '8th', '9th', '10th', '11th', '12th',
];
const standardRank = (value) => {
    const idx = STANDARD_ORDER.indexOf((value || '').trim().toLowerCase());
    // Unknown / empty standards sink to the bottom of the list.
    return idx === -1 ? STANDARD_ORDER.length + 1 : idx;
};
// program_id is a UUID column — a stray non-UUID value (e.g. a mislabeled
// quick-filter key) would make Postgres throw and 500 the whole request.
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const getAllStudents = async (user, { page = 1, limit = 50, centerId, programId, isActive, search, sortOrder, standard } = {}) => {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const currentPage = Math.max(Number(page) || 1, 1);
    const skip = (currentPage - 1) * safeLimit;
    // Only apply the programId filter for valid UUID(s). Anything else is ignored
    // instead of being passed to Prisma (which would raise a UUID cast error).
    let programFilter;
    if (programId) {
        const ids = String(programId).split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s));
        if (ids.length === 1)
            programFilter = ids[0];
        else if (ids.length > 1)
            programFilter = { in: ids };
    }
    // Swayam coordinator: always scoped to the Swayam 2 program (all centers).
    // (Multi-role: a supervisor who is ALSO a teacher/admin uses the normal
    // directory view, not the coordinator-only program lock.)
    let coordinatorProgramId;
    if (hasRole(user, 'supervisor') &&
        !hasAnyRole(user, ['teacher', 'super_admin', 'tech_admin', 'center_admin'])) {
        const swayamProgram = await prisma.program.findFirst({
            where: { name: { equals: 'Swayam 2', mode: 'insensitive' } },
            select: { id: true },
        });
        coordinatorProgramId = swayamProgram?.id;
    }
    // Build the base 'where' using the scope helper
    const where = scopedWhere(user, {
        isActive: isActive !== undefined ? isActive : true,
        // Teachers see only the students they registered ("my students").
        ...(hasRole(user, 'teacher') ? { createdById: user.userId } : {}),
        ...(centerId ? { centerId } : {}),
        ...(programFilter ? { programId: programFilter } : {}),
        ...(coordinatorProgramId ? { programId: coordinatorProgramId } : {}),
        ...(standard ? { standard: { in: String(standard).split(',').map((s) => s.trim()).filter(Boolean) } } : {}),
        ...(search ? { fullName: { contains: search, mode: "insensitive" } } : {}),
    });
    // Handle center filter overrides (supervisor is program-scoped, any center ok)
    if (centerId && !hasAnyRole(user, ['super_admin', 'tech_admin', 'supervisor'])) {
        if (!user.centerIds.includes(centerId)) {
            throw new ForbiddenError("You do not have access to this center");
        }
    }
    const include = {
        center: true,
        program: true,
        createdByUser: {
            select: { id: true, fullName: true },
        },
    };
    // The "Std" sort needs a custom KG → 12th ordering that a plain SQL ORDER BY
    // on a text column can't express, so sort in memory and paginate the result.
    if (sortOrder === 'std_asc' || sortOrder === 'std_desc') {
        const all = await prisma.student.findMany({ where, include });
        all.sort((a, b) => {
            const diff = standardRank(a.standard) - standardRank(b.standard);
            if (diff !== 0)
                return sortOrder === 'std_asc' ? diff : -diff;
            // tie-break within the same standard by name for a stable, readable order
            return (a.fullName || '').localeCompare(b.fullName || '');
        });
        const total = all.length;
        const students = all.slice(skip, skip + safeLimit);
        return { students, total, page: currentPage, totalPages: Math.ceil(total / safeLimit) };
    }
    // Roll-number sort must be numeric-aware ("2" before "10") → sort in memory.
    if (sortOrder === 'roll_asc' || sortOrder === 'roll_desc') {
        const all = await prisma.student.findMany({ where, include });
        const cmp = (a, b) => {
            const ra = String(a.rollNumber || '').trim();
            const rb = String(b.rollNumber || '').trim();
            if (ra && !rb)
                return -1;
            if (!ra && rb)
                return 1;
            if (ra && rb) {
                const c = ra.localeCompare(rb, undefined, { numeric: true, sensitivity: 'base' });
                if (c !== 0)
                    return c;
            }
            return String(a.fullName).localeCompare(String(b.fullName));
        };
        all.sort(cmp);
        if (sortOrder === 'roll_desc')
            all.reverse();
        const total = all.length;
        const students = all.slice(skip, skip + safeLimit);
        return { students, total, page: currentPage, totalPages: Math.ceil(total / safeLimit) };
    }
    // SQL-level sorting for every other mode
    let orderBy = { createdAt: 'desc' };
    if (sortOrder === 'name_asc')
        orderBy = { fullName: 'asc' };
    else if (sortOrder === 'name_desc')
        orderBy = { fullName: 'desc' };
    else if (sortOrder === 'class_asc')
        orderBy = { program: { name: 'asc' } };
    else if (sortOrder === 'class_desc')
        orderBy = { program: { name: 'desc' } };
    const [students, total] = await Promise.all([
        prisma.student.findMany({
            where,
            skip,
            take: safeLimit,
            orderBy,
            include,
        }),
        prisma.student.count({ where }),
    ]);
    return { students, total, page: currentPage, totalPages: Math.ceil(total / safeLimit) };
};
export const getStudentById = async (user, id) => {
    const student = await prisma.student.findUnique({
        where: { id },
        include: {
            center: true,
            program: true,
            attendanceRecords: {
                orderBy: { session: { sessionDate: "desc" } },
                take: 10,
            },
            examScores: true,
            feePayments: {
                orderBy: { paidAt: 'desc' },
            },
            createdByUser: {
                select: { id: true, fullName: true },
            },
        },
    });
    if (!student) {
        throw new NotFoundError("Student");
    }
    if (!hasAnyRole(user, ['super_admin', 'tech_admin', 'supervisor']) &&
        !user.centerIds.includes(student.centerId)) {
        throw new ForbiddenError("Cannot access student from another center");
    }
    // Teachers may only open the students they registered themselves.
    if (hasRole(user, 'teacher') && student.createdById !== user.userId) {
        throw new ForbiddenError("You can only view students you registered");
    }
    return student;
};
export const updateStudent = async (user, id, data) => {
    // Only Super Admin / Tech Admin may move a student to a different
    // Program or Center from the edit screen. Everyone else keeps the old
    // "locked after creation" behaviour. When it *is* changed, we never touch
    // or delete any existing attendance/exam/skill/fee history — those rows
    // already carry their own centerId at the time they were recorded, so
    // moving the student forward doesn't erase anything in the past. We also
    // log the center change to student_transfers for an audit trail, same as
    // the formal transfer workflow does.
    const isChangingCenterOrProgram = typeof data === "object" && data !== null && ("centerId" in data || "programId" in data);
    const canReassign = user.role === "super_admin" || user.role === "tech_admin";
    if (isChangingCenterOrProgram && !canReassign) {
        throw new ValidationError("Only Super Admin or Tech Admin can change a student's Program/Center");
    }
    const payload = data;
    console.log("UPDATE PAYLOAD:", JSON.stringify(payload));
    let previousCenterId = null;
    if (isChangingCenterOrProgram && payload.centerId) {
        const existing = await prisma.student.findFirst({ where: scopedWhere(user, { id }), select: { centerId: true } });
        if (!existing) {
            throw new NotFoundError("Student not found or access denied");
        }
        previousCenterId = existing.centerId;
    }
    const result = await prisma.student.updateMany({
        where: scopedWhere(user, { id }),
        data: {
            ...payload,
            ...(payload.dob ? { dob: new Date(payload.dob) } : {}),
        },
    });
    if (result.count === 0) {
        throw new NotFoundError("Student not found or access denied");
    }
    if (previousCenterId && payload.centerId && previousCenterId !== payload.centerId) {
        await prisma.studentTransfer.create({
            data: {
                studentId: id,
                fromCenterId: previousCenterId,
                toCenterId: payload.centerId,
                transferDate: new Date(),
                reason: "Program/Center changed from student edit screen",
                approvedBy: user.userId,
            },
        });
    }
    return prisma.student.findFirst({
        where: scopedWhere(user, { id }),
        include: {
            center: true,
            program: true,
        },
    });
};
/**
 * PERMANENT DELETE. Removes the student AND every record that references
 * them (attendance, exam scores, meeting attendance, form data, skills,
 * fees, transfers, activity/batch enrollments, parent links, alerts) in
 * one transaction, so nothing about the student remains anywhere in the app.
 * Access is still governed by scopedWhere (teacher → own students only,
 * center_admin → own centers, super/tech admin → all).
 */
export const deleteStudent = async (user, id) => {
    const student = await prisma.student.findFirst({
        where: scopedWhere(user, { id }),
        select: { id: true },
    });
    if (!student) {
        throw new NotFoundError("Student");
    }
    await prisma.$transaction([
        prisma.attendanceRecord.deleteMany({ where: { studentId: id } }),
        prisma.examScore.deleteMany({ where: { studentId: id } }),
        prisma.studentMeetingAttendance.deleteMany({ where: { studentId: id } }),
        prisma.formSubmission.deleteMany({ where: { studentId: id } }),
        prisma.formAssignment.deleteMany({ where: { studentId: id } }),
        prisma.studentSkillLog.deleteMany({ where: { studentId: id } }),
        prisma.feePayment.deleteMany({ where: { studentId: id } }),
        prisma.studentTransfer.deleteMany({ where: { studentId: id } }),
        prisma.activityEnrollment.deleteMany({ where: { studentId: id } }),
        prisma.batchEnrollment.deleteMany({ where: { studentId: id } }),
        prisma.parentStudent.deleteMany({ where: { studentId: id } }),
        prisma.alert.deleteMany({ where: { studentId: id } }),
        prisma.student.delete({ where: { id } }),
    ]);
    return { message: "Student permanently deleted" };
};
export const filterStudents = async (user, query = {}) => {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const safeLimit = Math.min(Math.max(parseInt(query.limit, 10) || 50, 1), 200);
    const skip = (page - 1) * safeLimit;
    const dobFilter = {};
    const today = new Date();
    if (query.ageMin) {
        const maxDob = new Date(today);
        maxDob.setFullYear(today.getFullYear() - Number(query.ageMin));
        dobFilter.lte = maxDob;
    }
    if (query.ageMax) {
        const minDob = new Date(today);
        minDob.setFullYear(today.getFullYear() - Number(query.ageMax));
        dobFilter.gte = minDob;
    }
    const where = scopedWhere(user, {
        ...(query.gender ? { gender: query.gender } : {}),
        ...(query.programId ? { programId: query.programId } : {}),
        ...(query.centerId ? { centerId: query.centerId } : {}),
        ...(Object.keys(dobFilter).length ? { dob: dobFilter } : {}),
    });
    const [students, total] = await Promise.all([
        prisma.student.findMany({
            where,
            include: { center: true, program: true },
            orderBy: { createdAt: "desc" },
            skip,
            take: safeLimit,
        }),
        prisma.student.count({ where }),
    ]);
    return { students, total, page, totalPages: Math.ceil(total / safeLimit) };
};
export const getStudentSummary = async (user, id) => {
    const student = await prisma.student.findFirst({
        where: scopedWhere(user, { id }),
        include: {
            center: true,
            program: true,
            attendanceRecords: {
                where: { session: { isHoliday: false } },
                include: { session: true },
                orderBy: { session: { sessionDate: "desc" } },
            },
            examScores: {
                include: { exam: { select: { examType: true } } },
            },
            formSubmissions: true,
        },
    });
    if (!student) {
        throw new NotFoundError("Student");
    }
    const totalSessions = student.attendanceRecords.length;
    const presentCount = student.attendanceRecords.filter((record) => record.status === "present").length;
    const attendancePercentage = totalSessions > 0 ? Number(((presentCount / totalSessions) * 100).toFixed(2)) : 0;
    const examScoresByType = student.examScores.reduce((acc, score) => {
        const examType = score.exam?.examType || "unknown";
        if (!acc[examType]) {
            acc[examType] = [];
        }
        acc[examType].push(score);
        return acc;
    }, {});
    return {
        student: {
            id: student.id,
            fullName: student.fullName,
            dob: student.dob,
            gender: student.gender,
            guardianName: student.guardianName,
            guardianPhone: student.guardianPhone,
            center: student.center,
            program: student.program,
            isActive: student.isActive,
            enrollmentDate: student.enrollmentDate,
        },
        attendance: {
            present: presentCount,
            total: totalSessions,
            percentage: attendancePercentage,
        },
        examScoresByType,
        formSubmissionsCount: student.formSubmissions.length,
    };
};
export const getStudentProfile = async (user, id) => {
    const student = await prisma.student.findFirst({
        where: scopedWhere(user, { id }),
        include: {
            center: true,
            program: true,
            attendanceRecords: {
                where: { session: { isHoliday: false } },
                include: { session: true },
                orderBy: { session: { sessionDate: "desc" } },
                take: 10,
            },
            examScores: {
                include: { exam: true, subject: true },
            },
            formSubmissions: {
                include: {
                    template: { select: { id: true, name: true, formType: true } },
                },
                orderBy: { submittedAt: "desc" },
                take: 25,
            },
        },
    });
    if (!student) {
        throw new NotFoundError("Student");
    }
    const records = student.attendanceRecords;
    const totalSessions = records.length;
    const presentCount = records.filter((r) => r.status === "present").length;
    const attendancePct = totalSessions > 0 ? Number(((presentCount / totalSessions) * 100).toFixed(1)) : 0;
    const examScoresList = student.examScores;
    let sumPct = 0;
    let n = 0;
    for (const es of examScoresList) {
        if (es.marks == null || !es.subject?.maxMarks)
            continue;
        sumPct += (Number(es.marks) / Number(es.subject.maxMarks)) * 100;
        n++;
    }
    const avgExamPct = n > 0 ? Number((sumPct / n).toFixed(1)) : null;
    const groupedTrend = [...records].reverse().reduce((acc, r) => {
        const d = r.session.sessionDate.toISOString().slice(0, 10);
        if (!acc[d]) {
            acc[d] = { date: d, present: r.status === "present" ? 1 : 0 };
        }
        else {
            acc[d].present = Math.max(acc[d].present, r.status === "present" ? 1 : 0);
        }
        return acc;
    }, {});
    const attendanceTrend = Object.values(groupedTrend);
    const bySubject = {};
    for (const es of examScoresList) {
        if (!es.subject)
            continue;
        const subj = es.subject.name;
        if (!bySubject[subj]) {
            bySubject[subj] = {};
        }
        const pct = (es.marks == null || !es.subject.maxMarks) ? null : (Number(es.marks) / Number(es.subject.maxMarks)) * 100;
        const type = es.exam?.examType;
        if (type === "baseline") {
            bySubject[subj].baseline = pct;
        }
        if (type === "endline") {
            bySubject[subj].endline = pct;
        }
    }
    const examComparison = Object.entries(bySubject).map(([subject, v]) => ({
        subject,
        baseline: v.baseline ?? null,
        endline: v.endline ?? null,
    }));
    // Fetch skill logs for this student
    const skillLogs = await prisma.studentSkillLog.findMany({
        where: { studentId: student.id },
        include: { skill: true },
        orderBy: { assessedOn: 'desc' },
    });
    // Build skill radar from latest skill logs
    const skillRadar = [];
    const seenSkills = new Set();
    for (const log of skillLogs) {
        const skillName = log.skill?.name || 'Unknown';
        if (!seenSkills.has(skillName)) {
            seenSkills.add(skillName);
            skillRadar.push({ skill: skillName, score: log.level ?? 0 });
        }
    }
    const skillScore = skillRadar.length > 0
        ? Number((skillRadar.reduce((sum, s) => sum + s.score, 0) / skillRadar.length).toFixed(1))
        : null;
    // Fetch career entries
    const careerTemplate = await prisma.formTemplate.findFirst({ where: { name: 'Career Tracking' } });
    const careerEntries = careerTemplate
        ? await prisma.formSubmission.findMany({
            where: { studentId: student.id, templateId: careerTemplate.id },
            orderBy: { submittedAt: 'desc' },
            take: 10,
        })
        : [];
    // Fetch parent links
    let parents = [];
    try {
        parents = await prisma.parentStudent.findMany({
            where: { studentId: student.id },
            include: { parent: { select: { id: true, fullName: true, email: true, phone: true } } },
        });
    }
    catch { /* ParentStudent may not have data */ }
    const { attendanceRecords: _ar, examScores: _ex, formSubmissions: _fs, ...studentRest } = student;
    return {
        student: studentRest,
        stats: {
            attendancePct,
            avgExamPct,
            skillScore,
        },
        attendanceTrend,
        examComparison,
        skillRadar,
        formSubmissions: student.formSubmissions,
        parents,
        careers: careerEntries.map(sub => ({ id: sub.id, studentId: sub.studentId, createdAt: sub.submittedAt, ...sub.data })),
    };
};
/* ─────────────────────────────────────────
   ATTENDANCE
───────────────────────────────────────── */
export const addAttendance = async (user, studentId, data) => {
    await getStudentById(user, studentId);
    return prisma.attendanceRecord.create({ data: { ...data, studentId } });
};
export const getAttendanceByStudent = async (user, studentId) => {
    await getStudentById(user, studentId);
    return prisma.attendanceRecord.findMany({
        where: { studentId },
        orderBy: { session: { sessionDate: "desc" } },
    });
};
export const updateAttendance = async (id, data) => {
    const record = await prisma.attendanceRecord.findUnique({ where: { id } });
    if (!record) {
        throw new NotFoundError("Attendance record");
    }
    return prisma.attendanceRecord.update({ where: { id }, data });
};
/* ─────────────────────────────────────────
   SKILLS
───────────────────────────────────────── */
export const addSkill = async (user, studentId, data) => {
    const student = await getStudentById(user, studentId);
    return prisma.studentSkillLog.create({
        data: {
            studentId: student.id,
            centerId: student.centerId,
            skillId: data.skillId,
            level: data.level,
            remarks: data.remarks,
            assessedBy: user.userId,
        },
        include: { skill: true, assessedByUser: { select: { fullName: true } } },
    });
};
export const getSkillsByStudent = async (user, studentId) => {
    const student = await getStudentById(user, studentId);
    return prisma.studentSkillLog.findMany({
        where: { studentId: student.id },
        include: { skill: true, assessedByUser: { select: { fullName: true } } },
        orderBy: { assessedOn: "desc" },
    });
};
export const updateSkill = async (id, data) => {
    const log = await prisma.studentSkillLog.findUnique({ where: { id } });
    if (!log)
        throw new NotFoundError("Skill log");
    return prisma.studentSkillLog.update({
        where: { id },
        data: { level: data.level, remarks: data.remarks },
        include: { skill: true, assessedByUser: { select: { fullName: true } } },
    });
};
export const deleteSkill = async (id) => {
    const log = await prisma.studentSkillLog.findUnique({ where: { id } });
    if (!log)
        throw new NotFoundError("Skill log");
    return prisma.studentSkillLog.delete({ where: { id } });
};
/* ─────────────────────────────────────────
   CAREERS (Linked to Forms)
───────────────────────────────────────── */
export const addCareer = async (user, studentId, data) => {
    const student = await getStudentById(user, studentId);
    let template = await prisma.formTemplate.findFirst({ where: { name: "Career Tracking" } });
    if (!template) {
        template = await prisma.formTemplate.create({
            data: {
                name: "Career Tracking",
                formType: "system",
                targetEntity: "student",
                createdBy: user.userId,
                schema: { fields: [] }
            }
        });
    }
    const submission = await prisma.formSubmission.create({
        data: {
            templateId: template.id,
            studentId: student.id,
            centerId: student.centerId,
            submittedBy: user.userId,
            data: data
        }
    });
    return { id: submission.id, studentId: submission.studentId, createdAt: submission.submittedAt, ...submission.data };
};
export const getCareersByStudent = async (user, studentId) => {
    const student = await getStudentById(user, studentId);
    const template = await prisma.formTemplate.findFirst({ where: { name: "Career Tracking" } });
    if (!template)
        return [];
    const submissions = await prisma.formSubmission.findMany({
        where: { studentId: student.id, templateId: template.id },
        orderBy: { submittedAt: 'desc' }
    });
    return submissions.map(sub => ({ id: sub.id, studentId: sub.studentId, createdAt: sub.submittedAt, ...sub.data }));
};
export const updateCareer = async (id, data) => {
    const submission = await prisma.formSubmission.findUnique({ where: { id } });
    if (!submission)
        throw new NotFoundError("Career record");
    const updated = await prisma.formSubmission.update({
        where: { id },
        data: { data }
    });
    return { id: updated.id, studentId: updated.studentId, createdAt: updated.submittedAt, ...updated.data };
};
export const deleteCareer = async (id) => {
    const submission = await prisma.formSubmission.findUnique({ where: { id } });
    if (!submission)
        throw new NotFoundError("Career record");
    return prisma.formSubmission.delete({ where: { id } });
};
/* ─────────────────────────────────────────
   TRANSFER WORKFLOW (FROM Shree)
───────────────────────────────────────── */
export const requestTransfer = async (user, studentIds) => {
    const effectiveUserId = user.userId;
    const result = await prisma.student.updateMany({
        where: {
            id: { in: studentIds },
            isActive: true,
            transferStatus: 'active',
            // Teachers can only request for their own students if we enforce ownership
            ...(hasRole(user, 'teacher') ? { createdById: effectiveUserId } : {}),
        },
        data: {
            transferStatus: 'pending_transfer',
        },
    });
    return { updated: result.count };
};
export const getTransferRequests = async (user) => {
    const where = scopedWhere(user, {
        transferStatus: 'pending_transfer',
    });
    return prisma.student.findMany({
        where,
        include: {
            center: true,
            program: true,
            createdByUser: {
                select: { id: true, fullName: true },
            },
        },
        orderBy: { updatedAt: 'desc' },
    });
};
export const completeTransfer = async (user, studentIds, newTeacherId, newCenterId) => {
    const effectiveUserId = user.userId;
    const students = await prisma.student.findMany({
        where: { id: { in: studentIds }, transferStatus: 'pending_transfer' },
    });
    if (students.length === 0) {
        throw new NotFoundError('No pending transfer students found');
    }
    await prisma.$transaction(async (tx) => {
        for (const s of students) {
            await tx.studentTransfer.create({
                data: {
                    studentId: s.id,
                    fromCenterId: s.centerId,
                    toCenterId: newCenterId,
                    transferDate: new Date(),
                    reason: 'Transfer via admin workflow',
                    approvedBy: effectiveUserId,
                },
            });
        }
        await tx.student.updateMany({
            where: { id: { in: studentIds } },
            data: {
                centerId: newCenterId,
                createdById: newTeacherId,
                transferStatus: 'active',
            },
        });
    });
    return { transferred: students.length };
};
/* ─────────────────────────────────────────
   FEE MANAGEMENT (FROM Shree)
───────────────────────────────────────── */
export const addFeePayment = async (user, studentId, amount, notes) => {
    const effectiveUserId = user.userId;
    const student = await getStudentById(user, studentId);
    const payment = await prisma.feePayment.create({
        data: {
            studentId: student.id,
            amount,
            notes: notes || null,
            createdBy: effectiveUserId,
        },
    });
    const agg = await prisma.feePayment.aggregate({
        where: { studentId: student.id },
        _sum: { amount: true },
    });
    const totalPaid = Number(agg._sum.amount || 0);
    const totalFees = Number(student.totalFees || 0);
    await prisma.student.update({
        where: { id: student.id },
        data: {
            feesPaid: totalPaid,
            isFullyPaid: totalFees > 0 && totalPaid >= totalFees,
        },
    });
    return payment;
};
export const getFeePayments = async (user, studentId) => {
    await getStudentById(user, studentId);
    return prisma.feePayment.findMany({
        where: { studentId },
        orderBy: { paidAt: 'desc' },
    });
};
export const updateStudentFees = async (user, studentId, data) => {
    const student = await getStudentById(user, studentId);
    const updateData = {};
    if (data.totalFees !== undefined)
        updateData.totalFees = data.totalFees;
    if (data.isFullyPaid !== undefined)
        updateData.isFullyPaid = data.isFullyPaid;
    return prisma.student.update({
        where: { id: student.id },
        data: updateData,
        include: { center: true, program: true },
    });
};
/* ─────────────────────────────────────────
   DASHBOARD SUMMARY
───────────────────────────────────────── */
export const getDashboardStats = async () => {
    const [totalStudents, totalAttendance, presentCount] = await Promise.all([
        prisma.student.count({ where: { isActive: true } }),
        prisma.attendanceRecord.count({ where: { student: { isActive: true }, session: { isHoliday: false } } }),
        prisma.attendanceRecord.count({ where: { status: "present", student: { isActive: true }, session: { isHoliday: false } } }),
    ]);
    const attendanceRate = totalAttendance > 0 ? Number(((presentCount / totalAttendance) * 100).toFixed(1)) : 0;
    return {
        totalStudents,
        totalSessions: totalAttendance,
        attendanceRate: `${attendanceRate}%`,
        avgSkills: { communication: 0, confidence: 0, computerSkill: 0, problemSolving: 0, languageSkill: 0 },
    };
};
