/**
 * permissions.config.js
 * ─────────────────────
 * Central, code-defined permission registry.
 *
 * Phase 1: Permissions are defined here in code (no DB round-trip on every
 * request). When you later want an admin UI to control permissions, migrate
 * to DB-backed permissions and use this file as the master list of valid
 * permission strings.
 *
 * To add a new permission:
 *   1. Add a key/value to PERMISSIONS.
 *   2. Add that value to the relevant role array in ROLE_PERMISSIONS.
 *
 * To add a new role:
 *   1. Add the role to the UserRole enum in schema.prisma.
 *   2. Add a new key to ROLE_PERMISSIONS below.
 */

// ── Available permission strings ─────────────────────────────────────────────
export const PERMISSIONS = Object.freeze({
    // ── Admin-only permissions ──
    VIEW_LOGS:        "view_logs",
    MANAGE_VEHICLES:  "manage_vehicles",
    MANAGE_CAMERAS:   "manage_cameras",
    MANAGE_ALERTS:    "manage_alerts",
    VIEW_LIVE_MAP:    "view_live_map",
    VIEW_DASHBOARD:   "view_dashboard",
    VIEW_ANALYTICS:   "view_analytics",

    // ── Guard permissions ──
    MANUAL_ENTRY:     "manual_entry",   // manually log a vehicle entry/exit
});

// ── Role → Permission map ─────────────────────────────────────────────────────
export const ROLE_PERMISSIONS = Object.freeze({
    ADMIN: Object.values(PERMISSIONS), // ADMIN gets every permission

    GUARD: [
        PERMISSIONS.MANUAL_ENTRY,
        PERMISSIONS.VIEW_LOGS,
        PERMISSIONS.VIEW_LIVE_MAP,
        PERMISSIONS.VIEW_DASHBOARD,
        PERMISSIONS.MANAGE_ALERTS,
    ],
});
