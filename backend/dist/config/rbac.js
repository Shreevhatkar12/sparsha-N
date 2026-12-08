export const ROLES = {
    SUPER_ADMIN: 'super_admin',
    TECH_ADMIN: 'tech_admin',
    CENTER_ADMIN: 'center_admin',
    SUPERVISOR: 'supervisor',
    TEACHER: 'teacher',
    STAFF: 'staff',
    VOLUNTEER: 'volunteer',
    GENERAL_VOLUNTEER: 'general_volunteer',
    SEHAT: 'sehat',
    PARENT: 'parent',
    SHAREHOLDER: 'shareholder',
};
export const PERMISSIONS = {
    VIEW_DASHBOARD: 'view_dashboard',
    MANAGE_STUDENTS: 'manage_students',
    MANAGE_ATTENDANCE: 'manage_attendance',
    MANAGE_EXAMS: 'manage_exams',
    ENTER_EXAM_SCORES: 'enter_exam_scores',
    MANAGE_SKILLS: 'manage_skills',
    MANAGE_CAREERS: 'manage_careers',
    MANAGE_ANNOUNCEMENTS: 'manage_announcements',
    MANAGE_USERS: 'manage_users',
    MANAGE_TRANSFERS: 'manage_transfers',
    MANAGE_FEES: 'manage_fees',
    MANAGE_FORMS: 'manage_forms',
    MANAGE_CENTERS: 'manage_centers',
    VIEW_REPORTS: 'view_reports',
    MANAGE_ACTIVITIES: 'manage_activities',
};
export const ROLE_PERMISSIONS = {
    [ROLES.SUPER_ADMIN]: Object.values(PERMISSIONS),
    [ROLES.TECH_ADMIN]: Object.values(PERMISSIONS),
    [ROLES.CENTER_ADMIN]: [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.MANAGE_STUDENTS,
        PERMISSIONS.MANAGE_ATTENDANCE,
        PERMISSIONS.MANAGE_EXAMS,
        PERMISSIONS.ENTER_EXAM_SCORES,
        PERMISSIONS.MANAGE_SKILLS,
        PERMISSIONS.MANAGE_CAREERS,
        PERMISSIONS.MANAGE_ANNOUNCEMENTS,
        PERMISSIONS.MANAGE_TRANSFERS,
        PERMISSIONS.MANAGE_FEES,
        PERMISSIONS.MANAGE_FORMS,
        PERMISSIONS.MANAGE_CENTERS,
        PERMISSIONS.VIEW_REPORTS,
        PERMISSIONS.MANAGE_ACTIVITIES,
    ],
    [ROLES.SUPERVISOR]: [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.MANAGE_STUDENTS,
        PERMISSIONS.MANAGE_ATTENDANCE,
        PERMISSIONS.MANAGE_EXAMS,
        PERMISSIONS.ENTER_EXAM_SCORES,
        PERMISSIONS.MANAGE_SKILLS,
        PERMISSIONS.MANAGE_CAREERS,
        PERMISSIONS.VIEW_REPORTS,
        PERMISSIONS.MANAGE_ACTIVITIES,
    ],
    [ROLES.TEACHER]: [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.MANAGE_STUDENTS,
        PERMISSIONS.MANAGE_ATTENDANCE,
        PERMISSIONS.ENTER_EXAM_SCORES,
        PERMISSIONS.MANAGE_SKILLS,
        PERMISSIONS.MANAGE_CAREERS,
        PERMISSIONS.MANAGE_TRANSFERS,
        PERMISSIONS.VIEW_REPORTS,
        PERMISSIONS.MANAGE_ACTIVITIES,
    ],
    [ROLES.STAFF]: [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.MANAGE_STUDENTS,
        PERMISSIONS.MANAGE_ATTENDANCE,
        PERMISSIONS.VIEW_REPORTS,
        PERMISSIONS.MANAGE_ACTIVITIES,
    ],
    [ROLES.VOLUNTEER]: [
        PERMISSIONS.VIEW_DASHBOARD,
    ],
    // General-purpose, rotating volunteers (e.g. college students on a
    // temporary basis). Kept deliberately minimal — they can help with
    // day-to-day attendance under a teacher/staff member's supervision, but
    // cannot manage students, exams, users, or anything center-level.
    // Widen this list later if a wider mandate is needed.
    [ROLES.GENERAL_VOLUNTEER]: [
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.MANAGE_ATTENDANCE,
    ],
    [ROLES.SEHAT]: [
        PERMISSIONS.VIEW_DASHBOARD,
    ],
    [ROLES.PARENT]: [],
    [ROLES.SHAREHOLDER]: [],
};
export const ADMIN_ROLES = [
    ROLES.SUPER_ADMIN,
    ROLES.TECH_ADMIN,
    ROLES.CENTER_ADMIN,
];
