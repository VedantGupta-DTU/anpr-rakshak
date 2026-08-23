import { StatusCodes } from "http-status-codes";
import prisma from "../models/prisma.js";
import redis from "../models/redis.js";
import ApiError from "../utils/ApiError.js";
import ApiResponse from "../utils/ApiResponse.js";
import asyncHandler from "../utils/asyncHandler.js";
import { normalisePlate } from "../utils/plate.js";
import { hashField, decryptVehicle } from "../utils/crypto.util.js";
import { KEY_ACTIVE, VEHICLE_TTL } from "../services/scan.service.js";
import { scanQueue } from "../utils/queue.js";
import { readPlates, checkHealth } from "../services/anpr.service.js";
import crypto from "crypto";

// Enqueue a scan for the worker. Shared by the edge webhook and the dashboard
// scanner so both go through exactly the same entry/exit logic.
const enqueueScan = async ({ camera_id, vehicleNo, rawPlate, scanTime, ocrConfidence, modelConfidence }) => {
    const jobId = crypto
        .createHash("md5")
        .update(`${camera_id}-${vehicleNo}-${scanTime.toISOString()}`)
        .digest("hex");

    await scanQueue.add(
        "processScanJob",
        { camera_id, vehicleNo, rawPlate, scanTime, ocrConfidence, modelConfidence },
        { jobId }
    );

    return jobId;
};

//  POST /api/v1/scan
export const processScan = asyncHandler(async (req, res) => {
    const { camera_id, vehicle_no, timestamp, confidence, model_confidence, raw_plate } = req.body;

    if (!camera_id) throw new ApiError(StatusCodes.BAD_REQUEST, "camera_id is required");
    if (!vehicle_no) throw new ApiError(StatusCodes.BAD_REQUEST, "vehicle_no is required");

    const vehicleNo = normalisePlate(vehicle_no);
    const rawPlate = raw_plate || vehicle_no;
    const scanTime = timestamp ? new Date(timestamp) : new Date();

    await enqueueScan({
        camera_id,
        vehicleNo,
        rawPlate,
        scanTime,
        ocrConfidence:   confidence ? parseFloat(confidence) : null,
        modelConfidence: model_confidence ? parseFloat(model_confidence) : null,
    });

    return res.status(StatusCodes.ACCEPTED).json(
        new ApiResponse(StatusCodes.ACCEPTED, { vehicleNo }, "Scan queued for processing")
    );
});


//  GET /api/v1/scan/logs
//  Query: page, limit, authorized (true/false), from, to, cameraId, logType
export const getLogs = asyncHandler(async (req, res) => {
    const { page = 1, limit = 20, authorized, from, to, cameraId, logType } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where = {};
    if (authorized !== undefined) where.isAuthorized = authorized === "true";
    if (cameraId) where.cameraId = cameraId;
    if (logType)  where.logType  = logType.toUpperCase();
    if (from || to) {
        where.entryTime = {};
        if (from) where.entryTime.gte = new Date(from);
        if (to)   where.entryTime.lte = new Date(to);
    }

    const [logs, total] = await Promise.all([
        prisma.entryExitLog.findMany({
            where,
            skip,
            take:    parseInt(limit),
            orderBy: { entryTime: "desc" },
            include: { camera: true, vehicle: true },
        }),
        prisma.entryExitLog.count({ where }),
    ]);

    // Decrypt vehicle relation fields if present; strip hash fields from response
    const safeLogs = logs.map(log => ({
        ...log,
        vehicle: log.vehicle ? decryptVehicle(log.vehicle) : null,
    }));

    return res.status(StatusCodes.OK).json(
        new ApiResponse(StatusCodes.OK, { logs: safeLogs, total, page: parseInt(page), limit: parseInt(limit) }, "Logs fetched")
    );
});


//  GET /api/v1/scan/logs/active
//  Vehicles currently on campus (no exit logged yet)
export const getActiveLogs = asyncHandler(async (req, res) => {
    const logs = await prisma.entryExitLog.findMany({
        where:   { exitTime: null, logType: "ENTRY" },
        orderBy: { entryTime: "desc" },
        include: { camera: true, vehicle: true },
    });

    // Enrich unverified logs with remaining allowed time via math on activeSession
    const enriched = await Promise.all(logs.map(async (log) => {
        const safeLog = { ...log, vehicle: log.vehicle ? decryptVehicle(log.vehicle) : null };

        if (!log.isAuthorized) {
            const activeRaw = await redis.get(KEY_ACTIVE(log.vehicleNo));
            if (activeRaw) {
                const { entryTime } = JSON.parse(activeRaw);
                const elapsed   = Math.round((Date.now() - new Date(entryTime)) / 1000);
                const remaining = Math.max(0, 1800 - elapsed);
                const allowedUntil = new Date(new Date(entryTime).getTime() + 1800 * 1000).toISOString();
                return { ...safeLog, allowedUntil, remainingSeconds: remaining, isOverdue: elapsed > 1800 };
            }
        }
        return safeLog;
    }));

    return res.status(StatusCodes.OK).json(
        new ApiResponse(StatusCodes.OK, { count: enriched.length, logs: enriched }, "Active vehicles fetched")
    );
});


//  GET /api/v1/scan/logs/:vehicleNo
//  All logs for a specific plate, with optional date range
export const getLogsByVehicle = asyncHandler(async (req, res) => {
    const vehicleNo     = normalisePlate(req.params.vehicleNo);
    const vehicleNoHash = hashField(vehicleNo); // use hash for DB query
    const { from, to }  = req.query;

    // Search logs by hash — vehicleNo in logs is kept as raw (audit), hash is for queries
    const where = { vehicleNoHash };
    if (from || to) {
        where.entryTime = {};
        if (from) where.entryTime.gte = new Date(from);
        if (to)   where.entryTime.lte = new Date(to);
    }

    const [logs, activeRaw] = await Promise.all([
        prisma.entryExitLog.findMany({
            where,
            orderBy: { entryTime: "desc" },
            include: { camera: true, vehicle: true },
        }),
        redis.get(KEY_ACTIVE(vehicleNo))
    ]);

    const safeLogs = logs.map(log => ({
        ...log,
        vehicle: log.vehicle ? decryptVehicle(log.vehicle) : null,
    }));

    return res.status(StatusCodes.OK).json(new ApiResponse(StatusCodes.OK, {
        vehicleNo,
        count:            safeLogs.length,
        logs:             safeLogs,
        currentlyOnCampus: !!activeRaw
    }, "Vehicle logs fetched"));
});

//  GET /api/v1/scan/entry-path/:entryId
//  Fetch tracking path for a specific entry session
export const getEntryPath = asyncHandler(async (req, res) => {
    const { entryId } = req.params;
    if (!entryId) throw new ApiError(StatusCodes.BAD_REQUEST, "entryId is required");

    const cacheKey = `entryPath:v2:${entryId}`;
    const cachedPath = await redis.get(cacheKey);
    
    // Check Redis cache
    if (cachedPath) {
        return res.status(StatusCodes.OK).json(
            new ApiResponse(StatusCodes.OK, { entryId, path: JSON.parse(cachedPath) }, "Path fetched from cache")
        );
    }

    // Fetch EntryExitLog and its sightings ordered by timestamp ascending
    const entryObj = await prisma.entryExitLog.findUnique({
        where: { id: entryId },
        include: { 
            camera: true,
            sightings: {
                orderBy: { timestamp: 'asc' },
                include: { camera: true }
            }
        }
    });

    if (!entryObj) {
        return res.status(StatusCodes.OK).json(
            new ApiResponse(StatusCodes.OK, { entryId, path: [] }, "No path data found")
        );
    }

    const path = [];
    let lastCameraId = null;

    // 1. Add the initial entry node if possible
    if (entryObj.camera && entryObj.logType === "ENTRY") {
        path.push({
            lat: entryObj.camera.lat,
            lng: entryObj.camera.long,
            timestamp: entryObj.entryTime,
            cameraId: entryObj.cameraId,
            cameraLocation: entryObj.camera.cameraLocation,
            type: "ENTRY"
        });
        lastCameraId = entryObj.cameraId;
    }

    // 2. Append all interior sightings
    for (const s of entryObj.sightings) {
        if (!s.camera) continue;
        
        path.push({
            lat: s.camera.lat,
            lng: s.camera.long,
            timestamp: s.timestamp,
            cameraId: s.cameraId,
            cameraLocation: s.camera.cameraLocation,
            type: "SIGHTING"
        });
        
        lastCameraId = s.cameraId;
    }

    // 3. If it's an EXIT log, the primary camera is actually the Exit Gate!
    if (entryObj.logType === "EXIT" && entryObj.camera) {
        if (entryObj.cameraId !== lastCameraId) {
            path.push({
                lat: entryObj.camera.lat,
                lng: entryObj.camera.long,
                timestamp: entryObj.exitTime || entryObj.entryTime,
                cameraId: entryObj.cameraId,
                cameraLocation: entryObj.camera.cameraLocation,
                type: "EXIT"
            });
        } else {
            // Overrode last sighting camera with exit status
            if (path.length > 0) {
                path[path.length - 1].type = "EXIT";
                path[path.length - 1].timestamp = entryObj.exitTime || path[path.length - 1].timestamp;
            }
        }
    }

    // Cache the result for 10 minutes (600 seconds)
    await redis.setex(cacheKey, 600, JSON.stringify(path));

    return res.status(StatusCodes.OK).json(
        new ApiResponse(StatusCodes.OK, { entryId, path }, "Path fetched from Database")
    );
});


//  POST /api/v1/scan/manual  (Guard only)
//  Guard manually registers a vehicle entry or exit at the gate.
//  Unlike processScan, this bypasses the YOLO queue and writes the log directly.
export const manualEntry = asyncHandler(async (req, res) => {
    const { camera_id, vehicle_no, log_type = "ENTRY", notes } = req.body;

    if (!camera_id) throw new ApiError(StatusCodes.BAD_REQUEST, "camera_id is required");
    if (!vehicle_no) throw new ApiError(StatusCodes.BAD_REQUEST, "vehicle_no is required");

    const validLogTypes = ["ENTRY", "EXIT"];
    if (!validLogTypes.includes(log_type.toUpperCase())) {
        throw new ApiError(StatusCodes.BAD_REQUEST, `log_type must be one of: ${validLogTypes.join(", ")}`);
    }

    // Verify camera exists
    const camera = await prisma.camera.findUnique({ where: { id: camera_id } });
    if (!camera) throw new ApiError(StatusCodes.NOT_FOUND, "Camera not found");

    const vehicleNo     = normalisePlate(vehicle_no);
    const vehicleNoHash = hashField(vehicleNo);
    const logType       = log_type.toUpperCase();
    const now           = new Date();

    // Check if vehicle is registered
    const registeredVehicle = await prisma.vehicle.findFirst({
        where: { vehicleNoHash },
    });

    let log;

    if (logType === "EXIT") {
        // Find the open ENTRY session for this vehicle
        const openSession = await prisma.entryExitLog.findFirst({
            where: { vehicleNoHash, exitTime: null, logType: "ENTRY" },
            orderBy: { entryTime: "desc" },
        });

        if (!openSession) {
            throw new ApiError(StatusCodes.CONFLICT, "No open entry session found for this vehicle");
        }

        const duration = Math.round((now - new Date(openSession.entryTime)) / 1000);

        log = await prisma.entryExitLog.update({
            where: { id: openSession.id },
            data: {
                logType: "EXIT",
                exitTime: now,
                vehicleDuration: duration,
                cameraId: camera_id,
            },
            include: { camera: true, vehicle: true },
        });

        // Remove from Redis active set
        await redis.del(KEY_ACTIVE(vehicleNo));

    } else {
        // ENTRY
        log = await prisma.entryExitLog.create({
            data: {
                cameraId:        camera_id,
                vehicleNo,
                vehicleNoHash,
                vehicleId:       registeredVehicle?.id ?? null,
                logType:         "ENTRY",
                isAuthorized:    !!registeredVehicle,
                rawPlate:        vehicleNo,
                ocrConfidence:   null,
                modelConfidence: null,
                entryTime:       now,
            },
            include: { camera: true, vehicle: true },
        });

        // Write to Redis active set — always setex so keys never leak
        const activePayload = JSON.stringify({
            vehicleNo,
            vehicleId:    log.vehicleId,
            isAuthorized: log.isAuthorized,
            entryTime:    now.toISOString(),
            logId:        log.id,
        });

        if (log.isAuthorized) {
            await redis.setex(KEY_ACTIVE(vehicleNo), VEHICLE_TTL, activePayload); // 24h
        } else {
            await redis.setex(KEY_ACTIVE(vehicleNo), 1800, activePayload); // 30-min guest window
        }

        // Schedule the 30-min overstay alarm for unregistered vehicles, identical to the
        // automated handleUnauthEntry path — the guard bypass should not skip this.
        if (!log.isAuthorized) {
            await scanQueue.add(
                "checkOverstayBomb",
                { logId: log.id, vehicleNoHash, rawPlate: vehicleNo },
                { delay: 30 * 60 * 1000 }
            );
        }
    }

    const safeLog = {
        ...log,
        vehicle: log.vehicle ? decryptVehicle(log.vehicle) : null,
    };

    return res.status(StatusCodes.CREATED).json(
        new ApiResponse(
            StatusCodes.CREATED,
            { log: safeLog },
            `Manual ${logType.toLowerCase()} recorded successfully`
        )
    );
});


//  POST /api/v1/scan/anpr   (Guard / Admin)
//  Upload a vehicle photo, run it through the Netra ANPR model service, and
//  return what the model read. Nothing is logged unless `commit` is set — the
//  operator confirms the plate first, because an OCR mistake at the gate is a
//  wrong entry in the permanent record.
//
//  multipart/form-data:
//    image      (required) — vehicle photo
//    camera_id  (required when commit=true) — which gate this scan belongs to
//    commit     (optional) — "true" queues the best valid plate as a real scan
export const anprScan = asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(StatusCodes.BAD_REQUEST, "image file is required");

    const { camera_id, commit } = req.body;
    const shouldCommit = String(commit).toLowerCase() === "true";

    if (shouldCommit && !camera_id) {
        throw new ApiError(StatusCodes.BAD_REQUEST, "camera_id is required to commit a scan");
    }

    let reading;
    try {
        reading = await readPlates(req.file.buffer, req.file.originalname, req.file.mimetype, {
            cameraId: camera_id,
            crops:    true,
        });
    } catch (error) {
        throw new ApiError(
            StatusCodes.SERVICE_UNAVAILABLE,
            `ANPR model service unavailable: ${error.message}`
        );
    }

    const plates = reading.plates ?? [];
    // The model service already returns plates best-first.
    const best = plates.find(p => p.valid && p.plate);

    let committed = null;

    if (shouldCommit) {
        if (!best) {
            throw new ApiError(
                StatusCodes.UNPROCESSABLE_ENTITY,
                "No readable plate found in the image — nothing was logged"
            );
        }

        const camera = await prisma.camera.findUnique({ where: { id: camera_id } });
        if (!camera) throw new ApiError(StatusCodes.NOT_FOUND, "Camera not found");

        const vehicleNo = normalisePlate(best.plate);
        const scanTime  = new Date();

        await enqueueScan({
            camera_id,
            vehicleNo,
            rawPlate:        best.raw_ocr || best.plate,
            scanTime,
            ocrConfidence:   best.confidence ?? null,
            modelConfidence: best.detection_confidence ?? null,
        });

        committed = { vehicleNo, cameraId: camera_id, scanTime };
    }

    return res.status(StatusCodes.OK).json(
        new ApiResponse(
            StatusCodes.OK,
            { plates, best: best ?? null, committed, timestamp: reading.timestamp },
            committed
                ? `Plate ${committed.vehicleNo} queued for processing`
                : `${plates.length} plate(s) detected`
        )
    );
});


//  GET /api/v1/scan/anpr/health
//  Is the model service up, and which engines has it loaded?
export const anprHealth = asyncHandler(async (_req, res) => {
    const health = await checkHealth();

    return res.status(StatusCodes.OK).json(
        new ApiResponse(
            StatusCodes.OK,
            health,
            health.online ? "ANPR model service is online" : "ANPR model service is offline"
        )
    );
});
