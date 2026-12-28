import { useEffect, useState } from 'react';
import { ShieldCheck, Mail, ArrowLeft, RefreshCw, UserRound, Clock } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { setAdmin } = useAuth();
  const [step, setStep] = useState('username'); // 'username' | 'otp'
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [expiresIn, setExpiresIn] = useState(60);
  const [resendCooldown, setResendCooldown] = useState(30);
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

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const { data } = await api.post('/auth/request-otp', { username: username.trim() });
      setChallengeId(data.challengeId);
      setDisplayName(data.displayName || data.username || username.trim());
      setMaskedEmail(data.maskedEmail);
      setExpiresIn(data.expiresInSeconds || 60);
      setResendCooldown(data.resendCooldownSeconds || 30);
      setOtp('');
      setStep('otp');
    } catch (err) {
      setError(getApiError(err, 'Could not send OTP. Please check your username.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSubmit = async (e) => {
    e.preventDefault();
    if (otp.length !== 6 || expiresIn === 0) return;
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const { data } = await api.post('/auth/verify-otp', { challengeId, otp: otp.trim() });
      setAdmin(data.admin);
    } catch (err) {
      setError(getApiError(err, 'Invalid OTP code'));
      if (err?.response?.data?.expired) {
        setExpiresIn(0);
      }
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
      setExpiresIn(data.expiresInSeconds || 60);
      setResendCooldown(data.resendCooldownSeconds || 30);
      setOtp('');
      setInfo('Fresh 6-digit OTP sent! Valid for 1 minute.');
    } catch (err) {
      setError(getApiError(err, 'Could not resend OTP'));
      const wait = err?.response?.data?.retryAfterSeconds;
      if (wait) setResendCooldown(wait);
    } finally {
      setResending(false);
    }
  };

  const isExpired = expiresIn === 0;
  const isUrgent = !isExpired && expiresIn <= 20;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-900 to-brand-900 px-4 py-8 sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-xl font-extrabold text-white shadow-lg shadow-brand-600/30">
            EB
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">ERP Billing Console</h1>
          <p className="mt-1.5 text-sm text-slate-300">
            Passwordless email OTP sign-in for central licensing &amp; billing
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/10 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:p-8">
          <div className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-700">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {step === 'username'
                ? 'Step 1 of 2 • Request Email OTP'
                : 'Step 2 of 2 • Enter 6-Digit OTP'}
            </span>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}
          {info && !error && (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              {info}
            </div>
          )}

          {step === 'username' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label htmlFor="username" className="label-text">
                  Username, Email or Mobile
                </label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    id="username"
                    name="username"
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Mathan, email or 9360163523"
                    className="input-field py-2.5 pl-9"
                  />
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
                <Mail className="h-4 w-4" />
                {submitting ? 'Sending OTP…' : 'Send 6-Digit OTP'}
              </button>

              <p className="pt-1 text-center text-xs leading-relaxed text-slate-500">
                No password required. A single-use 6-digit code (valid for <strong>1 minute</strong>) will be sent to your registered admin email.
              </p>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                <Mail className="h-4 w-4 shrink-0 text-brand-600" />
                <div className="min-w-0 leading-snug">
                  <div className="truncate text-xs text-slate-500">Signing in as {displayName}</div>
                  <div className="truncate font-semibold text-slate-900">Sent to {maskedEmail}</div>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="otp" className="label-text mb-0">
                    6-Digit OTP Code
                  </label>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 tabular-nums text-xs font-semibold ${
                      isExpired
                        ? 'bg-rose-100 text-rose-700'
                        : isUrgent
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-blue-50 text-brand-700'
                    }`}
                  >
                    <Clock className="h-3 w-3" />
                    {isExpired ? 'Expired' : formatTimer(expiresIn)}
                  </span>
                </div>
                <input
                  id="otp"
                  name="otp"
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
                  className="input-field tabular-nums py-3 text-center font-mono text-2xl font-bold tracking-[0.45em] sm:text-3xl"
                />
              </div>

              {isExpired ? (
                <button
                  type="button"
                  disabled={resendCooldown > 0 || resending}
                  onClick={handleResend}
                  className="btn-primary w-full py-2.5"
                >
                  <RefreshCw className={`h-4 w-4 ${resending ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0
                    ? `Code expired — Resend in ${resendCooldown}s`
                    : resending
                    ? 'Sending new OTP…'
                    : 'Code Expired — Resend OTP'}
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting || otp.length !== 6}
                  className="btn-primary w-full py-2.5"
                >
                  {submitting ? 'Verifying code…' : 'Verify & Sign In'}
                </button>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStep('username');
                    setError('');
                    setInfo('');
                    setOtp('');
                  }}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change Username
                </button>
                {!isExpired && (
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={handleResend}
                    className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700 disabled:text-slate-400"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">
          Single-use 1-minute OTP (bcrypt hashed) &bull; Max 5 attempts &bull; httpOnly JWT cookie
        </p>
      </div>
    </div>
  );
}
