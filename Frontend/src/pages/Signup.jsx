import { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { signUp, verifySignupOtp, resendOtp } from '../api';

const RESEND_COOLDOWN = 60; // seconds

export default function Signup({ onLogin }) {
  const [step, setStep] = useState('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSuccess, setResendSuccess] = useState('');
  const refs = useRef([]);
  const timerRef = useRef(null);

  // Start countdown when entering OTP step
  useEffect(() => {
    if (step === 'otp') startCooldown();
    return () => clearInterval(timerRef.current);
  }, [step]);

  function startCooldown() {
    setResendTimer(RESEND_COOLDOWN);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendTimer((t) => {
        if (t <= 1) { clearInterval(timerRef.current); return 0; }
        return t - 1;
      });
    }, 1000);
  }

  async function handleSignup(e) {
    e.preventDefault();
    if (password !== confirm) return setError('Passwords do not match');
    setError(''); setLoading(true);
    try {
      await signUp({ email, password });
      setStep('otp');
    } catch (err) {
      setError(err.response?.data?.message || 'Signup failed');
    } finally { setLoading(false); }
  }

  async function handleOtp(e) {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const res = await verifySignupOtp({ email, otp: otp.join('') });
      onLogin(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid OTP');
    } finally { setLoading(false); }
  }

  async function handleResend() {
    setResendSuccess(''); setError(''); setResendLoading(true);
    try {
      await resendOtp({ email, type: 'SIGNUP' });
      setOtp(['', '', '', '', '', '']);
      refs.current[0]?.focus();
      setResendSuccess('A new OTP has been sent to your email.');
      startCooldown();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to resend OTP. Please try again.');
    } finally { setResendLoading(false); }
  }

  function handleOtpChange(i, val) {
    if (!/^\d?$/.test(val)) return;
    const next = [...otp]; next[i] = val;
    setOtp(next);
    if (val && i < 5) refs.current[i + 1]?.focus();
  }

  function handleOtpKey(i, e) {
    if (e.key === 'Backspace' && !otp[i] && i > 0) refs.current[i - 1]?.focus();
  }

  // Paste a full 6-digit OTP into any box → distributes across all inputs
  const handleOtpPaste = useCallback((e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').trim().replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = Array(6).fill('');
    pasted.split('').forEach((ch, idx) => { next[idx] = ch; });
    setOtp(next);
    refs.current[Math.min(pasted.length - 1, 5)]?.focus();
  }, []);

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/dtu-logo.png" alt="DTU" />
          <h1>DTU Rakshak</h1>
          <p>Campus Vehicle Monitoring System</p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {resendSuccess && <div className="alert alert-success">{resendSuccess}</div>}

        {step === 'form' ? (
          <form onSubmit={handleSignup}>
            <p className="auth-subtitle">Create your admin account</p>
            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input className="form-input" type="email" placeholder="admin@dtu.ac.in"
                value={email} onChange={e => setEmail(e.target.value.toLowerCase())} required />
            </div>
            <div className="form-group">
              <label className="form-label">Password</label>
              <input className="form-input" type="password" placeholder="Min 8 characters"
                value={password} onChange={e => setPassword(e.target.value)} required minLength={6} />
            </div>
            <div className="form-group">
              <label className="form-label">Confirm Password</label>
              <input className="form-input" type="password" placeholder="Repeat password"
                value={confirm} onChange={e => setConfirm(e.target.value)} required />
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading ? <span className="spinner" /> : 'Create Account'}
            </button>
            <p className="auth-switch">Already have an account? <Link to="/login">Sign In</Link></p>
          </form>
        ) : (
          <form onSubmit={handleOtp}>
            <p className="auth-subtitle">
              Enter the 6-digit OTP sent to <strong>{email}</strong>
            </p>
            <div className="otp-grid">
              {otp.map((d, i) => (
                <input key={i} ref={el => refs.current[i] = el}
                  className="otp-input" maxLength={1} value={d}
                  onChange={e => handleOtpChange(i, e.target.value)}
                  onKeyDown={e => handleOtpKey(i, e)}
                  onPaste={handleOtpPaste}
                  inputMode="numeric"
                  autoComplete="one-time-code" />
              ))}
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading ? <span className="spinner" /> : 'Verify & Create Account'}
            </button>
            <div className="resend-row">
              {resendTimer > 0 ? (
                <span className="resend-countdown">Resend OTP in {resendTimer}s</span>
              ) : (
                <button type="button" className="resend-btn" onClick={handleResend}
                  disabled={resendLoading}>
                  {resendLoading ? 'Sending…' : 'Resend OTP'}
                </button>
              )}
            </div>
            <button type="button" onClick={() => setStep('form')}
              className="btn btn-secondary btn-full" style={{ marginTop: 8 }}>← Back</button>
          </form>
        )}
      </div>
    </div>
  );
}
