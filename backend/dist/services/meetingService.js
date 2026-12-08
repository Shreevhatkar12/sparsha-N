import prisma from '../lib/prisma.js';
// Multi-role: every role the user holds.
const rolesOf = (u) => Array.from(new Set([u.role, ...(u.roles || [])])).filter(Boolean);
export async function testMeetingService() {
    return {
        success: true,
        message: 'Meeting Service Working',
    };
}
export async function getMeetingStats() {
    const studentMeetings = await prisma.studentMeeting.count();
    const parentMeetings = await prisma.parentMeeting.count();
    return {
        studentMeetings,
        parentMeetings,
    };
}
export async function createStudentMeeting(userId, data) {
    const meeting = await prisma.studentMeeting.create({
        data: {
            centerId: data.centerId,
            programId: data.programId,
            standard: data.standard,
            meetingDate: new Date(data.meetingDate),
            meetingTime: data.meetingTime || null,
            topic: data.topic,
            description: data.description || null,
            createdBy: userId,
        },
    });
    // Save attendance rows (was previously dropped → "Students: 0").
    if (Array.isArray(data.attendance) && data.attendance.length > 0) {
        await prisma.studentMeetingAttendance.createMany({
            data: data.attendance
                .filter((a) => a && a.studentId)
                .map((a) => ({
                meetingId: meeting.id,
                studentId: a.studentId,
                isPresent: !!a.isPresent,
            })),
            skipDuplicates: true,
        });
    }
    return meeting;
}
export async function updateStudentMeeting(id, data) {
    const meeting = await prisma.studentMeeting.update({
        where: { id },
        data: {
            ...(data.centerId ? { centerId: data.centerId } : {}),
            ...(data.programId ? { programId: data.programId } : {}),
            ...(data.standard !== undefined ? { standard: data.standard } : {}),
            ...(data.meetingDate ? { meetingDate: new Date(data.meetingDate) } : {}),
            ...(data.meetingTime !== undefined ? { meetingTime: data.meetingTime || null } : {}),
            ...(data.topic ? { topic: data.topic } : {}),
            ...(data.description !== undefined ? { description: data.description || null } : {}),
        },
    });
    // Replace attendance if a fresh list is provided.
    if (Array.isArray(data.attendance)) {
        await prisma.studentMeetingAttendance.deleteMany({ where: { meetingId: id } });
        if (data.attendance.length > 0) {
            await prisma.studentMeetingAttendance.createMany({
                data: data.attendance
                    .filter((a) => a && a.studentId)
                    .map((a) => ({
                    meetingId: id,
                    studentId: a.studentId,
                    isPresent: !!a.isPresent,
                })),
                skipDuplicates: true,
            });
        }
    }
    return meeting;
}
export async function deleteStudentMeeting(id) {
    await prisma.studentMeetingAttendance.deleteMany({ where: { meetingId: id } });
    await prisma.studentMeeting.delete({ where: { id } });
    return { success: true };
}
export async function listStudentMeetings(user, filters) {
    const where = {};
    const myRoles = rolesOf(user);
    if (myRoles.includes('teacher') || myRoles.includes('center_admin')) {
        where.centerId = { in: user.centerIds };
    }
    // Teachers see ONLY the meetings they created themselves.
    if (myRoles.includes('teacher')) {
        where.createdBy = user.userId;
    }
    if (filters?.centerId)
        where.centerId = filters.centerId;
    if (filters?.programId)
        where.programId = filters.programId;
    return prisma.studentMeeting.findMany({
        where,
        include: {
            center: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
            createdByUser: { select: { id: true, fullName: true } },
            // Deleted students never appear in meeting counts.
            attendance: { where: { student: { isActive: true } } },
        },
        orderBy: { meetingDate: 'desc' },
    });
}
export async function getStudentMeetingById(id) {
    const meeting = await prisma.studentMeeting.findUnique({
        where: { id },
        include: {
            center: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
            createdByUser: { select: { id: true, fullName: true } },
            attendance: {
                // Deleted students never show up in a meeting's student list.
                where: { student: { isActive: true } },
                include: {
                    student: { select: { id: true, fullName: true, gender: true, rollNumber: true } },
                },
            },
        },
    });
    if (meeting) {
        // Roll-number order by default (numeric aware), then name.
        meeting.attendance.sort((a, b) => {
            const ra = (a.student.rollNumber || '').trim();
            const rb = (b.student.rollNumber || '').trim();
            if (ra && !rb)
                return -1;
            if (!ra && rb)
                return 1;
            if (ra && rb) {
                const cmp = ra.localeCompare(rb, undefined, { numeric: true, sensitivity: 'base' });
                if (cmp !== 0)
                    return cmp;
            }
            return a.student.fullName.localeCompare(b.student.fullName);
        });
    }
    return meeting;
}
export async function createParentMeeting(userId, data) {
    const meeting = await prisma.parentMeeting.create({
        data: {
            centerId: data.centerId,
            programId: data.programId,
            standard: data.standard,
            meetingDate: new Date(data.meetingDate),
            meetingTime: data.meetingTime || null,
            topic: data.topic,
            description: data.description || null,
            createdBy: userId,
        },
    });
    if (data.parents && Array.isArray(data.parents) && data.parents.length > 0) {
        await prisma.parentMeetingAttendance.createMany({
            data: data.parents.map((p) => ({
                meetingId: meeting.id,
                parentName: p.parentName,
                gender: p.gender,
            })),
        });
    }
    return meeting;
}
export async function updateParentMeeting(id, data) {
    const meeting = await prisma.parentMeeting.update({
        where: { id },
        data: {
            ...(data.centerId ? { centerId: data.centerId } : {}),
            ...(data.programId ? { programId: data.programId } : {}),
            ...(data.standard !== undefined ? { standard: data.standard } : {}),
            ...(data.meetingDate ? { meetingDate: new Date(data.meetingDate) } : {}),
            ...(data.meetingTime !== undefined ? { meetingTime: data.meetingTime || null } : {}),
            ...(data.topic ? { topic: data.topic } : {}),
            ...(data.description !== undefined ? { description: data.description || null } : {}),
        },
    });
    if (Array.isArray(data.parents)) {
        await prisma.parentMeetingAttendance.deleteMany({ where: { meetingId: id } });
        if (data.parents.length > 0) {
            await prisma.parentMeetingAttendance.createMany({
                data: data.parents
                    .filter((p) => p && p.parentName)
                    .map((p) => ({ meetingId: id, parentName: p.parentName, gender: p.gender })),
            });
        }
    }
    return meeting;
}
export async function deleteParentMeeting(id) {
    await prisma.parentMeetingAttendance.deleteMany({ where: { meetingId: id } });
    await prisma.parentMeeting.delete({ where: { id } });
    return { success: true };
}
export async function listParentMeetings(user, filters) {
    const where = {};
    const myRoles = rolesOf(user);
    if (myRoles.includes('teacher') || myRoles.includes('center_admin')) {
        where.centerId = { in: user.centerIds };
    }
    // Teachers see ONLY the parent meetings they created themselves.
    if (myRoles.includes('teacher')) {
        where.createdBy = user.userId;
    }
    if (filters?.centerId)
        where.centerId = filters.centerId;
    if (filters?.programId)
        where.programId = filters.programId;
    return prisma.parentMeeting.findMany({
        where,
        include: {
            center: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
            createdByUser: { select: { id: true, fullName: true } },
            attendance: true,
        },
        orderBy: { meetingDate: 'desc' },
    });
}
export async function getParentMeetingById(id) {
    return prisma.parentMeeting.findUnique({
        where: { id },
        include: {
            center: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
            createdByUser: { select: { id: true, fullName: true } },
            attendance: true,
        },
    });
}
