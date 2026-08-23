/**
 * AuthContext.jsx
 * ───────────────
 * Global authentication state for the app.
 *
 * Stores: { user: { id, email, role }, token: string | null }
 *
 * On mount, re-hydrates state from localStorage (token) and calls /auth/me
 * to get the current user's profile + role from the server. This ensures
 * the role is always authoritative (not just from a stale localStorage value).
 *
 * Usage:
 *   const { user, token, login, logout, loading } = useAuth();
 */

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [token, setToken] = useState(() => localStorage.getItem('accessToken'));
    const [user, setUser]   = useState(null);    // { id, email, role, isVerified }
    const [loading, setLoading] = useState(true); // true while /me fetch is in-flight

    // ── Hydrate user from server on mount / token change ──────────────────────
    useEffect(() => {
        if (!token) {
            setUser(null);
            setLoading(false);
            return;
        }

        let cancelled = false;
        setLoading(true);

        api.get('/auth/me')
            .then((res) => {
                if (!cancelled) setUser(res.data.data);
            })
            .catch(() => {
                // Token is invalid / expired — clear everything
                if (!cancelled) {
                    localStorage.removeItem('accessToken');
                    setToken(null);
                    setUser(null);
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => { cancelled = true; };
    }, [token]);

    // ── login: called after successful OTP verification ───────────────────────
    // data = { accessToken, email, role } from the API response
    const login = useCallback((data) => {
        localStorage.setItem('accessToken', data.accessToken);
        setToken(data.accessToken);
        // Set user immediately from the sign-in response for instant UI update;
        // the useEffect above will confirm/update from /me shortly after.
        setUser({ email: data.email, role: data.role });
    }, []);

    // ── logout: clears all state ──────────────────────────────────────────────
    const logout = useCallback(() => {
        localStorage.removeItem('accessToken');
        setToken(null);
        setUser(null);
    }, []);

    // ── Helpers ───────────────────────────────────────────────────────────────
    const isAdmin = user?.role === 'ADMIN';
    const isGuard = user?.role === 'GUARD';

    return (
        <AuthContext.Provider value={{ user, token, loading, login, logout, isAdmin, isGuard }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
    return ctx;
}
