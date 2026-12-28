import { useEffect, useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowLeft, RefreshCw, KeyRound } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { setAdmin } = useAuth();
  const [step, setStep] = useState('password'); // 'password' | 'otp'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [expiresIn, setExpiresIn] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (step !== 'otp') return;
    const interval = setInterval(() => {
      setExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [step]);

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const { data } = await api.post('/auth/login', { username, password });
      setChallengeId(data.challengeId);
      setMaskedEmail(data.maskedEmail);
      setExpiresIn(data.expiresInSeconds || 300);
      setResendCooldown(data.resendCooldownSeconds || 30);
      setOtp('');
      setInfo(data.message);
      setStep('otp');
    } catch (err) {
      setError(getApiError(err, 'Invalid username or password'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const { data } = await api.post('/auth/verify-otp', { challengeId, otp: otp.trim() });
      setAdmin(data.admin);
    } catch (err) {
      setError(getApiError(err, 'Invalid OTP code'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setError('');
    setInfo('');
    setResending(true);
    try {
      const { data } = await api.post('/auth/resend-otp', { challengeId });
      setChallengeId(data.challengeId);
      setExpiresIn(data.expiresInSeconds || 300);
      setResendCooldown(data.resendCooldownSeconds || 30);
      setOtp('');
      setInfo(data.message);
    } catch (err) {
      setError(getApiError(err, 'Could not resend OTP'));
      const wait = err?.response?.data?.retryAfterSeconds;
      if (wait) setResendCooldown(wait);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-900 to-brand-900 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-xl font-extrabold text-white shadow-lg shadow-brand-600/30">
            EB
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">ERP Billing Console</h1>
          <p className="mt-1.5 text-sm text-slate-300">
            Centralized user licensing, invoicing &amp; payment portal
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/10 bg-white p-6 shadow-2xl sm:p-8">
          <div className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-700">
            <ShieldCheck className="h-4 w-4" />
            {step === 'password' ? 'Step 1 of 2 • Admin Sign In' : 'Step 2 of 2 • Email OTP Verification'}
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}
          {info && !error && (
            <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800">
              {info}
            </div>
          )}

          {step === 'password' ? (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor="username" className="label-text">
                  Username
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="username"
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin1"
                    className="input-field pl-9"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="label-text">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="input-field pl-9"
                  />
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
                {submitting ? 'Verifying credentials…' : 'Continue to OTP'}
              </button>

              <p className="pt-2 text-center text-xs text-slate-500">
                A 6-digit single-use OTP will be sent to the configured admin email after password verification.
              </p>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                <Mail className="h-4 w-4 shrink-0 text-brand-600" />
                <span>
                  Code sent to <strong className="text-slate-900">{maskedEmail}</strong>
                </span>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="otp" className="label-text mb-0">
                    6-Digit OTP Code
                  </label>
                  <span
                    className={`tabular-nums text-xs font-semibold ${
                      expiresIn <= 60 ? 'text-rose-600' : 'text-slate-500'
                    }`}
                  >
                    {expiresIn > 0 ? `Expires in ${formatTimer(expiresIn)}` : 'Expired'}
                  </span>
                </div>
                <input
                  id="otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="input-field tabular-nums py-3 text-center font-mono text-2xl font-bold tracking-[0.5em]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || otp.length !== 6 || expiresIn === 0}
                className="btn-primary w-full py-2.5"
              >
                {submitting ? 'Verifying code…' : 'Verify & Sign In'}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStep('password');
                    setError('');
                    setInfo('');
                  }}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || resending}
                  onClick={handleResend}
                  className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700 disabled:text-slate-400"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">
          Protected with bcrypt hashing, single-use OTP &amp; httpOnly JWT cookies.
        </p>
      </div>
    </div>
  );
}
