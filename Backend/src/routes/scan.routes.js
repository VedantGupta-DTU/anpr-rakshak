import { Router } from "express";
import {
    processScan,
    getLogs,
    getActiveLogs,
    getLogsByVehicle,
    getEntryPath,
    manualEntry,
    anprScan,
    anprHealth,
} from "../controllers/scan.controller.js";
import verifyJWT from "../middlewares/auth.middleware.js";
import verifyEdgeApiKey from "../middlewares/edgeAuth.middleware.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import { uploadImage } from "../middlewares/upload.middleware.js";
import { PERMISSIONS } from "../configs/permissions.config.js";

const router = Router();

// ── Edge device route ──────────────────────────────────────────────────────────
// Authenticated by shared API key (X-Edge-Api-Key header), NOT a user JWT.
// Edge devices (cameras running YOLO + Flask) call this when a plate is detected.

// router.post("/", verifyEdgeApiKey, processScan); // for production   
router.post("/", processScan); // for development

// ── Guard: manual entry route ──────────────────────────────────────────────────
// Requires a valid user JWT AND the manual_entry permission (GUARD role).
router.post("/manual", verifyJWT, requirePermission(PERMISSIONS.MANUAL_ENTRY), manualEntry);

// ── ANPR scanner (dashboard camera / photo upload) ─────────────────────────────
// Uploads an image, runs it through the Netra ANPR model service, and returns
// the reading. Same permission as manual entry: whoever may log a vehicle at
// the gate may scan one. Passing commit=true queues it as a real scan.
router.post("/anpr", verifyJWT, requirePermission(PERMISSIONS.MANUAL_ENTRY), uploadImage, anprScan);
router.get("/anpr/health", verifyJWT, requirePermission(PERMISSIONS.MANUAL_ENTRY), anprHealth);

// ── Dashboard routes (admin UI) ────────────────────────────────────────────────
// Requires a valid user JWT AND the view_logs permission.
router.get("/logs", verifyJWT, requirePermission(PERMISSIONS.VIEW_LOGS), getLogs);               // ?page&limit&authorized&from&to&cameraId&logType
router.get("/logs/active", verifyJWT, requirePermission(PERMISSIONS.VIEW_LOGS), getActiveLogs);
router.get("/logs/:vehicleNo", verifyJWT, requirePermission(PERMISSIONS.VIEW_LOGS), getLogsByVehicle);      // ?from&to for date range
router.get("/entry-path/:entryId", verifyJWT, requirePermission(PERMISSIONS.VIEW_LOGS), getEntryPath);

export default router;

