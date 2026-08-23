/**
 * Forbidden.jsx — 403 Access Denied page
 * Shown when an authenticated user navigates to a route their role doesn't permit.
 * Uses the same font / colour tokens as the rest of the app.
 */

import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ShieldX, ArrowLeft } from 'lucide-react';

export default function Forbidden() {
    const navigate = useNavigate();
    const { user } = useAuth();

    function goHome() {
        if (user?.role === 'GUARD')      navigate('/guard/manual-entry', { replace: true });
        else if (user?.role === 'ADMIN') navigate('/dashboard', { replace: true });
        else                             navigate('/login', { replace: true });
    }

    return (
        <div style={{
            minHeight: '100vh',
            background: 'var(--bg)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            gap: 12,
            textAlign: 'center',
        }}>
            {/* Icon */}
            <div style={{
                width: 72,
                height: 72,
                borderRadius: '50%',
                background: 'var(--red-lt)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 4,
            }}>
                <ShieldX size={36} color="var(--red)" />
            </div>

            {/* Status */}
            <div style={{ fontSize: 56, fontWeight: 800, color: 'var(--red)', lineHeight: 1 }}>403</div>

            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>
                Access Denied
            </h1>

            <p style={{ fontSize: 14, color: 'var(--muted)', maxWidth: 340, lineHeight: 1.6 }}>
                You don&apos;t have permission to view this page.
                {user?.role && (
                    <> Your current role is{' '}
                        <span className="badge gray" style={{ verticalAlign: 'middle' }}>
                            {user.role}
                        </span>.
                    </>
                )}
            </p>

            <button
                onClick={goHome}
                className="btn btn-secondary"
                style={{ marginTop: 8, fontWeight: 600 }}
            >
                <ArrowLeft size={15} />
                Back to my dashboard
            </button>
        </div>
    );
}
