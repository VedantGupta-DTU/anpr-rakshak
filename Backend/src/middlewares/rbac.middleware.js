/**
 * rbac.middleware.js
 * ──────────────────
 * Role-Based Access Control middleware.
 *
 * Assumes verifyJWT has already run and attached req.user (with a `role` field).
 *
 * Usage examples:
 *
 *   // Require a specific permission (preferred — decoupled from role names):
 *   router.post('/manual', verifyJWT, requirePermission(PERMISSIONS.MANUAL_ENTRY), handler);
 *
 *   // Require one of a set of roles (useful for coarse-grained guards):
 *   router.use(verifyJWT, requireRole('ADMIN'));
 */

import { StatusCodes } from "http-status-codes";
import ApiError from "../utils/ApiError.js";
import { ROLE_PERMISSIONS } from "../configs/permissions.config.js";
import logger from "../utils/logger.js";

/**
 * Middleware factory — allow access only if the authenticated user's role
 * grants the specified permission.
 *
 * @param {string} permission - A PERMISSIONS constant value (e.g. 'manual_entry')
 */
export const requirePermission = (permission) => (req, _res, next) => {
    const userRole = req.user?.role;
    const allowed  = ROLE_PERMISSIONS[userRole] ?? [];

    if (allowed.includes(permission)) {
        if (req.logger) {
            req.logger.debug(`Permission granted: ${permission}`, {
                userId: req.user?.id,
                userRole,
                path: req.path,
            });
        }
        return next();
    }

    if (req.logger) {
        req.logger.warn(`Permission denied: ${permission}`, {
            userId: req.user?.id,
            userRole,
            path: req.path,
        });
    }

    throw new ApiError(
        StatusCodes.FORBIDDEN,
        `Access denied: '${permission}' permission required`
    );
};

/**
 * Middleware factory — allow access only if the authenticated user has one
 * of the specified roles.
 *
 * @param {...string} roles - One or more role names (e.g. 'ADMIN', 'GUARD')
 */
export const requireRole = (...roles) => (req, _res, next) => {
    const userRole = req.user?.role;

    if (roles.includes(userRole)) {
        if (req.logger) {
            req.logger.debug(`Role access granted: ${roles.join(", ")}`, {
                userId: req.user?.id,
                userRole,
                path: req.path,
            });
        }
        return next();
    }

    if (req.logger) {
        req.logger.warn(`Role access denied: requires one of [${roles.join(", ")}]`, {
            userId: req.user?.id,
            userRole,
            path: req.path,
        });
    }

    throw new ApiError(
        StatusCodes.FORBIDDEN,
        `Access denied: requires one of [${roles.join(", ")}]`
    );
};
