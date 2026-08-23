/**
 * test-rbac-manual.js
 * ───────────────────
 * End-to-end test suite for RBAC, guard login, and POST /scan/manual.
 *
 * Prerequisites:
 *   - Backend running:  npm run dev  (PORT from .env, default 2006)
 *   - SKIP_OTP=true in .env
 *   - Guard seeded:     node scripts/seed-guard.js
 *
 * Run:
 *   node scripts/test-rbac-manual.js
 */

import "dotenv/config";
import fetch from "node-fetch";

const BASE  = `http://localhost:${process.env.PORT ?? 2006}/api/v1`;
const ADMIN_EMAIL    = "testadmin_rbac@dtu.ac.in";
const ADMIN_PASSWORD = "Admin@Test2025!";
const GUARD_EMAIL    = process.env.GUARD_EMAIL    ?? "guard@dtu.ac.in";
const GUARD_PASSWORD = process.env.GUARD_PASSWORD ?? "Guard@DTU2025!";

// Plates deliberately weird enough not to collide with real data
const PLATE_UNAUTH = "XX00XX0000"; // will NOT be in vehicles table
const PLATE_AUTH   = "TT99TT9999"; // created during setup
const PLATE_ACTIVE = "YY11YY1111"; // used for active-state checks

let adminToken = null;
let guardToken = null;
let cameraId   = null;
let passed = 0, failed = 0;

// ── Helpers ───────────────────────────────────────────────────────────────────

function ok(cond, label, detail = "") {
    if (cond) { console.log(`  ✅  ${label}`); passed++; }
    else       { console.log(`  ❌  ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}

async function req(method, path, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const r = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, body: json };
}

// ── Phase 0: Setup ────────────────────────────────────────────────────────────

async function setup() {
    console.log("\n── PHASE 0: Setup ───────────────────────────────────────");

    // Create admin (idempotent — ignore errors if already exists)
    await req("POST", "/auth/signup", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    await req("POST", "/auth/signup/verify-otp", { email: ADMIN_EMAIL, otp: "000000" });

    // Sign in admin (works whether just created or existing)
    await req("POST", "/auth/signin", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    const aRes = await req("POST", "/auth/signin/verify-otp", { email: ADMIN_EMAIL, otp: "000000" });
    adminToken = aRes.body?.data?.accessToken;
    ok(!!adminToken, "Admin token obtained");

    // Sign in guard
    await req("POST", "/auth/signin", { email: GUARD_EMAIL, password: GUARD_PASSWORD });
    const gRes = await req("POST", "/auth/signin/verify-otp", { email: GUARD_EMAIL, otp: "000000" });
    guardToken = gRes.body?.data?.accessToken;
    ok(!!guardToken, "Guard token obtained");
    ok(gRes.body?.data?.role === "GUARD", "Sign-in response contains role: GUARD");

    // Get a real camera ID (data is the array directly from GET /cameras)
    const cams = await req("GET", "/cameras", null, adminToken);
    const camList = Array.isArray(cams.body?.data) ? cams.body.data : [];
    if (camList.length === 0) {
        // No cameras in DB — create a test one
        const nc = await req("POST", "/cameras", {
            lat: 28.7507, long: 77.1152,
            cameraType: "ENTRY", cameraLocation: "Test Gate (auto-created by test suite)",
        }, adminToken);
        cameraId = nc.body?.data?.id;
        console.log(`  ℹ️   No cameras found — created test camera: ${cameraId}`);
    } else {
        cameraId = camList[0].id;
    }
    ok(!!cameraId, `Camera obtained: ${cameraId}`);

    if (!adminToken || !guardToken || !cameraId) {
        console.error("\n💥  Setup failed — cannot continue. Check server is running and guard is seeded.");
        process.exit(1);
    }

    // Create test registered vehicle (ignore conflict if already exists)
    await req("POST", "/vehicles", {
        name: "RBAC Test Driver", fathersName: "Test", dept: "TEST",
        dateOfIssue: "2024-01-01", vehicleType: "4W",
        stickerNo: "STK-RBAC-01", vehicleNo: PLATE_AUTH, mobileNo: "9000000001",
    }, adminToken);
    console.log(`  ℹ️   Registered vehicle ${PLATE_AUTH} ensured`);
}

// ── Phase 1: RBAC ─────────────────────────────────────────────────────────────

async function testRbac() {
    console.log("\n── PHASE 1: RBAC ────────────────────────────────────────");

    // No token → 401
    const r1 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0001" });
    ok(r1.status === 401, "1.1  No token → 401");

    // Garbage token → 401
    const r2 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0001" }, "bad.token.here");
    ok(r2.status === 401, "1.2  Garbage token → 401");

    // Guard token → can call /scan/manual (has manual_entry permission)
    const r3 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0099" }, guardToken);
    ok([201, 409].includes(r3.status), `1.3  Guard → /scan/manual → ${r3.status} (has permission)`);
    // cleanup
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0099", log_type: "EXIT" }, guardToken);

    // Admin token → can also call /scan/manual (ADMIN has all permissions)
    const r4 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0098" }, adminToken);
    ok([201, 409].includes(r4.status), `1.4  Admin → /scan/manual → ${r4.status} (has permission)`);
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0098", log_type: "EXIT" }, adminToken);

    // /auth/me → correct roles
    const meGuard = await req("GET", "/auth/me", null, guardToken);
    ok(meGuard.body?.data?.role === "GUARD", "1.5  /auth/me → role: GUARD");

    const meAdmin = await req("GET", "/auth/me", null, adminToken);
    ok(meAdmin.body?.data?.role === "ADMIN", "1.6  /auth/me → role: ADMIN");

    // Role embedded in JWT payload
    try {
        const payload = JSON.parse(Buffer.from(guardToken.split(".")[1], "base64url").toString());
        ok(payload.role === "GUARD", `1.7  JWT payload.role === "GUARD" (decoded: ${payload.role})`);
    } catch {
        ok(false, "1.7  JWT payload decode failed");
    }
}

// ── Phase 2: Manual ENTRY ─────────────────────────────────────────────────────

async function testManualEntry() {
    console.log("\n── PHASE 2: Manual ENTRY ────────────────────────────────");

    // Validation
    const v1 = await req("POST", "/scan/manual", { vehicle_no: "DL0AA0001" }, guardToken);
    ok(v1.status === 400, "2.1  Missing camera_id → 400");

    const v2 = await req("POST", "/scan/manual", { camera_id: cameraId }, guardToken);
    ok(v2.status === 400, "2.2  Missing vehicle_no → 400");

    const v3 = await req("POST", "/scan/manual", { camera_id: "00000000-0000-0000-0000-000000000000", vehicle_no: "DL0AA0001" }, guardToken);
    ok(v3.status === 404, "2.3  Non-existent camera_id → 404");

    const v4 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "DL0AA0001", log_type: "INVALID" }, guardToken);
    ok(v4.status === 400, "2.4  Invalid log_type → 400");

    // Unregistered vehicle ENTRY
    // Ensure clean state first
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_UNAUTH, log_type: "EXIT" }, guardToken);

    const u = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_UNAUTH, log_type: "ENTRY" }, guardToken);
    ok(u.status === 201,                         "2.5  ENTRY unregistered → 201");
    ok(u.body?.data?.log?.isAuthorized === false, "2.5  isAuthorized: false");
    ok(u.body?.data?.log?.logType === "ENTRY",   "2.5  logType: ENTRY");
    ok(u.body?.data?.log?.exitTime === null,     "2.5  exitTime: null");
    ok(u.body?.data?.log?.vehicle === null,      "2.5  vehicle relation: null (unregistered)");

    // Registered vehicle ENTRY
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_AUTH, log_type: "EXIT" }, guardToken);

    const a = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_AUTH, log_type: "ENTRY" }, guardToken);
    ok(a.status === 201,                        "2.6  ENTRY registered → 201");
    ok(a.body?.data?.log?.isAuthorized === true,"2.6  isAuthorized: true");
    ok(a.body?.data?.log?.vehicle !== null,     "2.6  vehicle relation populated");
    ok(a.body?.data?.log?.vehicle?.dept === "TEST", `2.6  vehicle.dept: ${a.body?.data?.log?.vehicle?.dept}`);

    // Default log_type is ENTRY
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "ZZ00ZZ0000", log_type: "EXIT" }, guardToken);
    const d = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "ZZ00ZZ0000" }, guardToken);
    ok(d.status === 201,                          "2.7  Omitting log_type → 201");
    ok(d.body?.data?.log?.logType === "ENTRY",    "2.7  Default logType: ENTRY");
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: "ZZ00ZZ0000", log_type: "EXIT" }, guardToken);
}

// ── Phase 3: Manual EXIT ──────────────────────────────────────────────────────

async function testManualExit() {
    console.log("\n── PHASE 3: Manual EXIT ─────────────────────────────────");

    // EXIT registered vehicle (open session from Phase 2.6)
    const r1 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_AUTH, log_type: "EXIT" }, guardToken);
    ok(r1.status === 201,                                       "3.1  EXIT with open session → 201");
    ok(r1.body?.data?.log?.logType === "EXIT",                  "3.1  logType: EXIT");
    ok(r1.body?.data?.log?.exitTime !== null,                   "3.1  exitTime set");
    ok(typeof r1.body?.data?.log?.vehicleDuration === "number", `3.1  vehicleDuration: ${r1.body?.data?.log?.vehicleDuration}s`);

    // EXIT again (no open session) → 409
    const r2 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_AUTH, log_type: "EXIT" }, guardToken);
    ok(r2.status === 409, "3.2  EXIT with no open session → 409");
    ok(r2.body?.success === false, "3.2  success: false on 409");

    // EXIT unregistered (open session from Phase 2.5)
    const r3 = await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_UNAUTH, log_type: "EXIT" }, guardToken);
    ok(r3.status === 201,                      "3.3  EXIT unregistered vehicle → 201");
    ok(r3.body?.data?.log?.exitTime !== null,  "3.3  exitTime set");
}

// ── Phase 4: Active vehicle state ─────────────────────────────────────────────

async function testActiveState() {
    console.log("\n── PHASE 4: Active State ────────────────────────────────");

    // Clean start
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_ACTIVE, log_type: "EXIT" }, guardToken);

    // ENTRY → should appear in /scan/logs/active
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_ACTIVE, log_type: "ENTRY" }, guardToken);
    const a1 = await req("GET", "/scan/logs/active", null, adminToken);
    const inActive = (a1.body?.data?.logs ?? []).some(l => l.vehicleNo === PLATE_ACTIVE);
    ok(inActive, `4.1  ${PLATE_ACTIVE} appears in /scan/logs/active after ENTRY`);

    // EXIT → should disappear from active list
    await req("POST", "/scan/manual", { camera_id: cameraId, vehicle_no: PLATE_ACTIVE, log_type: "EXIT" }, guardToken);
    const a2 = await req("GET", "/scan/logs/active", null, adminToken);
    const stillIn = (a2.body?.data?.logs ?? []).some(l => l.vehicleNo === PLATE_ACTIVE);
    ok(!stillIn, `4.2  ${PLATE_ACTIVE} removed from /scan/logs/active after EXIT`);

    // Per-vehicle history shows both ENTRY and EXIT logs
    const hist = await req("GET", `/scan/logs/${PLATE_ACTIVE}`, null, adminToken);
    ok(hist.status === 200,                 "4.3  GET /scan/logs/:vehicleNo → 200");
    ok((hist.body?.data?.count ?? 0) >= 1, `4.3  History has ${hist.body?.data?.count} record(s)`);
    ok(hist.body?.data?.currentlyOnCampus === false, "4.3  currentlyOnCampus: false after EXIT");
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
    console.log("═══════════════════════════════════════════════════════");
    console.log("  DTU Rakshak — RBAC & Manual Entry Test Suite");
    console.log(`  Target : ${BASE}`);
    console.log("═══════════════════════════════════════════════════════");

    try {
        await setup();
        await testRbac();
        await testManualEntry();
        await testManualExit();
        await testActiveState();
    } catch (err) {
        console.error("\n💥  Unexpected error:", err.message, err.stack);
    }

    const total = passed + failed;
    console.log("\n═══════════════════════════════════════════════════════");
    console.log(`  Results: ${passed}/${total} passed`);
    if (failed === 0) console.log("  🎉  All tests passed!");
    else              console.log(`  ⚠️   ${failed} test(s) failed — review output above`);
    console.log("═══════════════════════════════════════════════════════\n");
    process.exit(failed > 0 ? 1 : 0);
}

main();
