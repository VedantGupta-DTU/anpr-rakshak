/**
 * @fileoverview ANPR scanner API service.
 *
 * Sends a vehicle photo to the backend, which forwards it to the Netra ANPR
 * model service (YOLO detection + grammar-constrained plate decoding) and
 * returns what the model read.
 *
 * Two-step by design: `scanImage` only reads the plate, `scanImage(..., true)`
 * commits it as a real gate scan. The operator confirms the number in between,
 * because an OCR mistake at the gate becomes a wrong permanent log entry.
 */

import api from './client';

/**
 * Read the plates in an image.
 *
 * @param {File}    file       Image file from a file picker or camera capture.
 * @param {string}  cameraId   Gate camera this scan belongs to.
 * @param {boolean} commit     When true, queue the best plate as a real scan.
 */
export const scanImage = (file, cameraId, commit = false) => {
    const fd = new FormData();
    fd.append('image', file);
    if (cameraId) fd.append('camera_id', cameraId);
    if (commit) fd.append('commit', 'true');

    // Content-Type must be undefined so Axios drops its default
    // 'application/json' and lets the browser set the multipart boundary.
    return api.post('/scan/anpr', fd, {
        headers: { 'Content-Type': undefined },
        timeout: 60_000,          // model inference can outlast the 15 s default
    });
};

/** Is the model service reachable, and which engines has it loaded? */
export const getAnprHealth = () => api.get('/scan/anpr/health');
