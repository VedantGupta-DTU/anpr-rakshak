/**
 * @fileoverview Scan / Logs API service.
 *
 * Entry/exit log retrieval for the admin dashboard.
 * Scanning is handled exclusively by edge devices (cameras running YOLO + Flask)
 * which POST directly to /api/v1/scan using their X-Edge-Api-Key header.
 *
 * Guard manual entry is handled by POST /api/v1/scan/manual (JWT + RBAC).
 */

import api from './client';

export const getLogs = (params) => api.get('/scan/logs', { params });
export const getActiveLogs = () => api.get('/scan/logs/active');
export const getVehicleLogs = (vehicleNo) => api.get(`/scan/logs/${vehicleNo}`);
export const getEntryPath = (entryId) => api.get(`/scan/entry-path/${entryId}`);

/** Guard: manually record a vehicle entry or exit at the gate */
export const manualEntry = (data) => api.post('/scan/manual', data);

