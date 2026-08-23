/**
 * @fileoverview Admin API service.
 *
 * Administrative operations:
 * - Guard user management (list, create, update, delete)
 */

import api from './client';

// Get all guard users
export const getGuards = () => api.get('/admin/users');

// Create a new guard user
export const createGuard = (data) => api.post('/admin/users', data);

// Update an existing guard user
export const updateGuard = (id, data) => api.put(`/admin/users/${id}`, data);

// Delete a guard user
export const deleteGuard = (id) => api.delete(`/admin/users/${id}`);