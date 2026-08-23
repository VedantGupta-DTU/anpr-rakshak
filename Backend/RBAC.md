# DTU Rakshak — Role-Based Access Control (RBAC)

This document covers the RBAC architecture introduced alongside the `GUARD` role. Read this before adding new roles, permissions, or role-gated routes.

---

## Overview

The system uses **code-defined permissions** stored in a single registry file. Roles are stored in the database on the `User` model. There is no per-request DB lookup for permissions — the mapping is resolved in memory from the registry.

| Concept | Where |
|---|---|
| Role values | `UserRole` enum in `schema.prisma` |
| Permission strings | `src/configs/permissions.config.js` |
| Role → Permission map | `src/configs/permissions.config.js` (same file) |
| JWT enforcement | `src/middlewares/auth.middleware.js` — attaches `req.user` with `role` |
| Route-level enforcement | `src/middlewares/rbac.middleware.js` — `requirePermission()`, `requireRole()` |

---

## Roles

Defined as a Prisma enum. All existing users default to `ADMIN`.

```prisma
enum UserRole {
  ADMIN   // Full access to all dashboard features
  GUARD   // Limited access — manual gate entry only
}

model User {
  // ...
  role UserRole @default(ADMIN)
}
```

---

## Permissions Registry — `src/configs/permissions.config.js`

All valid permission strings are listed here. This is the **single source of truth**. A permission string that doesn't appear here cannot be granted.

```js
export const PERMISSIONS = Object.freeze({
    // Admin-level
    VIEW_LOGS:        "view_logs",
    MANAGE_VEHICLES:  "manage_vehicles",
    MANAGE_CAMERAS:   "manage_cameras",
    MANAGE_ALERTS:    "manage_alerts",
    VIEW_LIVE_MAP:    "view_live_map",
    VIEW_DASHBOARD:   "view_dashboard",
    VIEW_ANALYTICS:   "view_analytics",

    // Guard-level
    MANUAL_ENTRY:     "manual_entry",
});

export const ROLE_PERMISSIONS = Object.freeze({
    ADMIN: Object.values(PERMISSIONS), // ADMIN gets every permission

    GUARD: [
        PERMISSIONS.MANUAL_ENTRY,
    ],
});
```

### Adding a new permission

1. Add a key to `PERMISSIONS`.
2. Add the value to the relevant role array in `ROLE_PERMISSIONS`.

```js
// Example: give guards read access to entry logs
export const PERMISSIONS = Object.freeze({
    // ...
    VIEW_LOGS: "view_logs",   // already exists
});

export const ROLE_PERMISSIONS = Object.freeze({
    GUARD: [
        PERMISSIONS.MANUAL_ENTRY,
        PERMISSIONS.VIEW_LOGS,   // ← add here
    ],
});
```

Then gate the route:

```js
router.get("/logs", verifyJWT, requirePermission(PERMISSIONS.VIEW_LOGS), getLogs);
```

### Adding a new role

1. Add the value to the `UserRole` enum in `schema.prisma`.
2. Run `npx prisma migrate dev --name add_<role>_role`.
3. Add a new key to `ROLE_PERMISSIONS` in `permissions.config.js`.

---

## RBAC Middleware — `src/middlewares/rbac.middleware.js`

Must be applied **after** `verifyJWT` (which populates `req.user`).

### `requirePermission(permission)`

Checks whether the authenticated user's role grants the specified permission. **Preferred** — decoupled from role names.

```js
import { requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../configs/permissions.config.js';

// Only callers with the manual_entry permission (i.e. GUARD) can call this:
router.post("/manual", verifyJWT, requirePermission(PERMISSIONS.MANUAL_ENTRY), manualEntry);

// Only callers with view_logs (i.e. ADMIN or any future role granted it):
router.get("/logs", verifyJWT, requirePermission(PERMISSIONS.VIEW_LOGS), getLogs);
```

Returns `403 Forbidden` with the message `"Access denied: '<permission>' permission required"` if the check fails.

### `requireRole(...roles)`

Checks the role directly. Use when you want coarse-grained access based on role name rather than a specific permission — for example, protecting an entire router.

```js
import { requireRole } from '../middlewares/rbac.middleware.js';

// Lock an entire router to admins only:
router.use(verifyJWT, requireRole('ADMIN'));

// Allow both ADMIN and a future SUPERVISOR role:
router.get("/reports", verifyJWT, requireRole('ADMIN', 'SUPERVISOR'), getReports);
```

Returns `403 Forbidden` with `"Access denied: requires one of [ADMIN]"` if the check fails.

---

## Migration

The `role` column was added in migration `0002_add_user_role`:

```sql
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'GUARD');
ALTER TABLE "users" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'ADMIN';
```

To apply to a fresh database:

```bash
npx prisma migrate deploy --schema src/prisma/schema.prisma
```

To create a new migration after a future schema change:

```bash
npx prisma migrate dev --name add_user_role --schema src/prisma/schema.prisma
```

> If using a Supabase pooler URL for `DATABASE_URL`, override `DIRECT_URL` to the same value when running migrations from the CLI — the pooler connection works for `migrate deploy`.

---

## Provisioning Users — `scripts/seed-guard.js`

Guard users cannot self-register. They are created by running the seed script.

```bash
# From the Backend/ directory:
node scripts/seed-guard.js
```

The script reads `GUARD_EMAIL` and `GUARD_PASSWORD` from `.env` (with safe defaults for development):

```env
GUARD_EMAIL=guard@dtu.ac.in
GUARD_PASSWORD=Guard@DTU2025!
```

The script is **idempotent** — safe to re-run. If the guard user already exists and is verified, it prints a message and exits without making changes.

**What it creates:**

| Field | Value |
|---|---|
| `email` | `GUARD_EMAIL` env var |
| `password` | bcrypt-hashed `GUARD_PASSWORD` |
| `role` | `GUARD` |
| `isVerified` | `true` (pre-verified, no OTP needed) |

> Change the default password in production before running this script.

---

## JWT Payload

The access token now includes `role`:

```js
// Payload encoded in the JWT:
{ id: "uuid", email: "guard@dtu.ac.in", role: "GUARD" }
```

The sign-in and sign-up OTP verification responses also include `role` in the response body so the frontend can set auth state immediately without an extra `/me` call:

```json
{
  "data": {
    "accessToken": "eyJ...",
    "email": "guard@dtu.ac.in",
    "role": "GUARD"
  }
}
```

---

## Guard Route — Design Decisions

### Why `POST /scan/manual` is a separate handler, not routed through `POST /scan`

The automated `POST /scan` pipeline pushes a job into BullMQ and returns `202 Accepted` before the database is written. The guard's `POST /scan/manual` cannot share this path for three reasons:

| Blocker | Detail |
|---------|--------|
| **Synchronous response** | Guard UI needs `201 Created` + full `log` object immediately. `processScanJob` returns `void`; the queue is async. |
| **`log_type` vs `camera.cameraType`** | The automated pipeline derives ENTRY/EXIT from `camera.cameraType`. A guard may submit `log_type: "EXIT"` via an ENTRY camera (offline override) — the automated path would create a second ENTRY instead. The guard's explicit `log_type` overrides hardware configuration. |
| **Alert semantics** | `processScanJob` fires `CONCURRENT_ENTRY_OVERWRITE` and `EXIT_WITHOUT_ENTRY` anomaly alerts for unexpected machine scans. Guard actions are deliberate overrides — these alerts are not appropriate and would noise up the dashboard. |

### What IS connected to the automated pipeline

Even though the handler writes the DB directly, the resulting `active:<plate>` Redis key is identical in structure to what the automated path produces. This means:

- **Interior YOLO sightings** automatically link to the manually-created session.
- **Map path plotting** (`GET /scan/entry-path/:id`) works identically.
- **Overstay bomb** (`checkOverstayBomb`) is explicitly scheduled for unregistered vehicles — same 30-min alarm as the automated `handleUnauthEntry`.

---

## Phase 2: Admin-Controlled Permissions (Future)

The current Phase 1 approach defines permissions in code. When you want admins to control permissions from a UI:

1. Create a `Permission` model in the database with a many-to-many relation to roles.
2. Add `GET/POST /api/v1/admin/roles` API endpoints.
3. Cache the role→permission map in Redis (keyed by role, TTL = 5 minutes, invalidated on change).
4. Update `requirePermission()` to read from Redis instead of `ROLE_PERMISSIONS`.

The `PERMISSIONS` constant in `permissions.config.js` continues to serve as the **master list of valid permission strings** — the database just controls which role gets which ones.

Route definitions (`requirePermission(PERMISSIONS.MANUAL_ENTRY)`) require **zero changes** in Phase 2.
