import { ROLE_PERMISSIONS } from "../config/rbac.js";
export const requirePermission = (permission) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ success: false, message: "Authentication is required" });
        }
        // Multi-role: a user is allowed if ANY of their roles grants the permission.
        const roles = [
            req.user.role,
            ...(req.user.roles || []),
        ];
        const allowedPermissions = new Set(roles.flatMap((r) => ROLE_PERMISSIONS[r] || []));
        if (!allowedPermissions.has(permission)) {
            return res.status(403).json({
                success: false,
                message: `Forbidden: requires ${permission} permission`,
            });
        }
        next();
    };
};
