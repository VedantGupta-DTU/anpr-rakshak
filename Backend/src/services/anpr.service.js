/**
 * anpr.service.js
 * ───────────────
 * Client for the Netra ANPR model service (the Flask process in `model/`).
 *
 * The model service normally runs on the edge device next to the camera and
 * posts detections straight to /api/v1/scan. This client covers the other
 * direction: a dashboard user uploads a photo, the backend forwards it to the
 * model service, and the reading comes back for review before anything is
 * written to the logs.
 *
 * The backend never loads a model itself — it only speaks HTTP to this service.
 */

import env from "../configs/env.config.js";
import logger from "../utils/logger.js";

const TIMEOUT_MS = 30_000; // plate reading is CPU-bound; a cold engine is slow

/** Build a URL against the configured model service base. */
const modelUrl = (path) => new URL(path, env.modelServiceUrl).toString();

/**
 * Run detection + recognition on an image buffer.
 *
 * @param {Buffer} buffer        Raw image bytes.
 * @param {string} filename      Original filename (for the multipart part).
 * @param {string} mimetype      Image MIME type.
 * @param {object} [options]
 * @param {string} [options.cameraId]   Echoed back by the model service.
 * @param {boolean} [options.crops]     Ask for a base64 crop of each plate.
 * @returns {Promise<{plates: Array, timestamp: string}>}
 */
export const readPlates = async (buffer, filename, mimetype, options = {}) => {
    const form = new FormData();
    form.append("image", new Blob([buffer], { type: mimetype }), filename);
    if (options.cameraId) form.append("camera_id", options.cameraId);
    if (options.crops) form.append("crops", "true");

    const response = await fetch(modelUrl("/process"), {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`Model service responded ${response.status}: ${body.slice(0, 200)}`);
    }

    return response.json();
};

/**
 * Liveness probe for the model service.
 * Never throws — an unreachable model service is a reportable state, not a
 * server error, so the dashboard can render an "offline" badge.
 */
export const checkHealth = async () => {
    try {
        const response = await fetch(modelUrl("/health"), {
            signal: AbortSignal.timeout(5_000),
        });
        if (!response.ok) {
            return { online: false, error: `Model service responded ${response.status}` };
        }
        return { online: true, ...(await response.json()) };
    } catch (error) {
        logger.warn("ANPR model service unreachable", {
            url: env.modelServiceUrl,
            error: error.message,
        });
        return { online: false, error: error.message };
    }
};
