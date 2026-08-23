import { Router } from "express";
import verifyJwt from "../middlewares/auth.middleware.js";
import { getAlerts, acknowledgeAlert, resolveAlert } from "../controllers/alert.controller.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import { PERMISSIONS } from "../configs/permissions.config.js";

const router = Router();

// All alert routes require authentication and MANAGE_ALERTS permission
router.use(verifyJwt);
router.use(requirePermission(PERMISSIONS.MANAGE_ALERTS));

router.get("/",                     getAlerts);
router.patch("/:id/acknowledge",    acknowledgeAlert);
router.patch("/:id/resolve",        resolveAlert);

export default router;
