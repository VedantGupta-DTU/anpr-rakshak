import { Router } from "express";
import {
    createCamera,
    getCameras,
    getCamera,
    updateCamera,
    deleteCamera,
    bulkImportCameras,
} from "../controllers/camera.controller.js";
import verifyJWT from "../middlewares/auth.middleware.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import { PERMISSIONS } from "../configs/permissions.config.js";
import { uploadCsv } from "../middlewares/upload.middleware.js";

const router = Router();

// All camera routes require authentication
router.use(verifyJWT);

// Read routes - accessible by anyone with VIEW_DASHBOARD (or general authenticated users)
router.get("/", getCameras);
router.get("/:id", getCamera);

// Mutation routes - strictly require MANAGE_CAMERAS
const requireManage = requirePermission(PERMISSIONS.MANAGE_CAMERAS);
router.post("/bulk", requireManage, uploadCsv, bulkImportCameras);
router.post("/", requireManage, createCamera);
router.put("/:id", requireManage, updateCamera);
router.delete("/:id", requireManage, deleteCamera);

export default router;
