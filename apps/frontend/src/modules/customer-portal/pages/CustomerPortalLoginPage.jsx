import { useState, useEffect, useId } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import useCompanyStore from '@/app/store/companyStore';
import {
  ShoppingBag,
  Lock,
  User,
  Eye,
  EyeOff,
  Loader2,
  Shield,
  Sun,
  Moon
} from 'lucide-react';

const THEME_KEY = 'cp_store_theme';

/**
 * Floating pastel popsicle silhouettes that drift continuously upward
 * behind the sign-in card with gentle horizontal sway and tilt wobble.
 * Negative delays ensure the viewport is richly populated on first paint.
 */
const FLOATING_POPSICLES = [
  { id: 'pink-left', left: '16%', size: 62, rotate: -48, duration: 15, delay: -8.5, light: '#F38FB6', dark: '#8E2960', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: false },
  { id: 'amber-left', left: '4%', size: 58, rotate: 34, duration: 18, delay: -2.0, light: '#F0CA7A', dark: '#9B6B0D', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: false },
  { id: 'mint-mid-left', left: '31%', size: 58, rotate: 36, duration: 16, delay: -1.5, light: '#7CD9B2', dark: '#0E754F', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: false },
  { id: 'lavender-top', left: '44%', size: 50, rotate: -32, duration: 17, delay: -13.5, light: '#B9A7EA', dark: '#563B91', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: true },
  { id: 'peach-top-right', left: '58%', size: 58, rotate: -28, duration: 14, delay: -11.0, light: '#F2B07E', dark: '#8E4B1A', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: false },
  { id: 'cyan-right', left: '72%', size: 62, rotate: 54, duration: 15.5, delay: -5.2, light: '#73D2DE', dark: '#17747B', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: false },
  { id: 'lime-far-right', left: '86%', size: 60, rotate: 58, duration: 17.5, delay: -6.4, light: '#A5E36A', dark: '#4E821E', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: false },
  { id: 'teal-low-right', left: '94%', size: 52, rotate: -24, duration: 19, delay: -15.0, light: '#8ADFD0', dark: '#146B5C', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: true },
  { id: 'berry-bottom', left: '22%', size: 48, rotate: 68, duration: 20, delay: -16.2, light: '#F6A5C4', dark: '#7D2856', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: true },
  { id: 'sky-bottom', left: '66%', size: 50, rotate: -42, duration: 18.5, delay: -17.0, light: '#8AC8F5', dark: '#1D5E8F', stickLight: '#DFCEB6', stickDark: '#8F8270', hideMobile: true }
];

function PopsicleVector({ color, stickColor }) {
  return (
    <svg
      viewBox="0 0 64 110"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-full h-auto block select-none"
      aria-hidden="true"
    >
      {/* Wooden stick */}
      <rect x="27" y="70" width="10" height="34" rx="5" fill={stickColor} />
      {/* Rounded ice-bar body */}
      <rect x="11" y="6" width="42" height="72" rx="21" fill={color} />
    </svg>
  );
}

/**
 * Storefront scalloped awning bottom edge attached flush beneath the header banner.
 */
function StorefrontAwningEdge({ isDark }) {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 400 22"
      preserveAspectRatio="none"
      className="w-full h-[18px] sm:h-[20px] block -mt-[1px] pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={isDark ? '#0B805F' : '#0B7B5C'} />
          <stop offset="50%" stopColor={isDark ? '#07684D' : '#07694E'} />
          <stop offset="100%" stopColor={isDark ? '#05533E' : '#055640'} />
        </linearGradient>
      </defs>
      <path
        d="M0,0 L400,0 L400,10 Q382,22 364,10 Q346,20 328,10 Q310,23 292,10 Q274,20 256,10 Q238,22 220,10 Q202,20 184,10 Q166,23 148,10 Q130,20 112,10 Q94,22 76,10 Q58,20 40,10 Q22,22 0,10 Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M0,0 L400,0 L400,6 Q382,16 364,6 Q346,14 328,6 Q310,16 292,6 Q274,14 256,6 Q238,16 220,6 Q202,14 184,6 Q166,16 148,6 Q130,14 112,6 Q94,16 76,6 Q58,14 40,6 Q22,16 0,6 Z"
        fill={isDark ? '#0D8E69' : '#0D8C69'}
        opacity="0.35"
      />
    </svg>
  );
}

export default function CustomerPortalLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const autoToken = searchParams.get('token');
  const setSession = useCustomerPortalStore((s) => s.setSession);
  const existingSessionToken = useCustomerPortalStore((s) => s.token);
  const company = useCompanyStore((s) => s.company);

  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(Boolean(autoToken));
  const [error, setError] = useState('');

  const isDark = theme === 'dark';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [isDark, theme]);

  // Support auto-generated shareable login link: /customer-portal/login?token=...
  useEffect(() => {
    if (!autoToken) return undefined;
    let active = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const res = await customerApi.post('/customer-portal/auth/login', { token: autoToken });
        if (!active) return;
        setSession(res.data.token, res.data.account, res.data.customer);
        navigate('/customer-portal/store', { replace: true });
      } catch (err) {
        if (!active) return;
        setError(err.response?.data?.error || 'Auto-login link is invalid or expired.');
        setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [autoToken, navigate, setSession]);

  useEffect(() => {
    if (!autoToken && existingSessionToken) {
      navigate('/customer-portal/store', { replace: true });
    }
  }, [autoToken, existingSessionToken, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await customerApi.post('/customer-portal/auth/login', { username, password });
      setSession(res.data.token, res.data.account, res.data.customer);
      navigate('/customer-portal/store', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Invalid username or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full relative overflow-hidden bg-[#ECFAF4] dark:bg-[#021E14] flex items-center justify-center px-4 py-14 sm:py-16 transition-colors duration-500">
      {/* Scoped GPU-accelerated keyframes for floating popsicles */}
      <style>{`
        @keyframes cpPopsicleRise {
          0% {
            transform: translate3d(0, 112vh, 0) rotate(var(--cp-rot-start, -25deg));
            opacity: 0;
          }
          6% {
            opacity: 1;
          }
          50% {
            transform: translate3d(18px, 44vh, 0) rotate(var(--cp-rot-mid, 25deg));
            opacity: 1;
          }
          94% {
            opacity: 1;
          }
          100% {
            transform: translate3d(-10px, -22vh, 0) rotate(var(--cp-rot-end, -15deg));
            opacity: 0;
          }
        }
        .cp-popsicle-float {
          position: fixed;
          top: 0;
          will-change: transform, opacity;
          animation-name: cpPopsicleRise;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
          pointer-events: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .cp-popsicle-float {
            animation: none;
            top: 22vh;
            opacity: 0.7;
          }
        }
      `}</style>

      {/* Ambient Floating Popsicle Background Layer */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
        {FLOATING_POPSICLES.map((p) => (
          <div
            key={p.id}
            className={`cp-popsicle-float transition-opacity duration-500 ${p.hideMobile ? 'hidden sm:block' : 'block'}`}
            style={{
              left: p.left,
              width: `clamp(${Math.round(p.size * 0.68)}px, 4.2vw, ${p.size}px)`,
              animationDuration: `${p.duration}s`,
              animationDelay: `${p.delay}s`,
              '--cp-rot-start': `${p.rotate}deg`,
              '--cp-rot-mid': `${p.rotate + 24}deg`,
              '--cp-rot-end': `${p.rotate - 16}deg`
            }}
          >
            <PopsicleVector
              color={isDark ? p.dark : p.light}
              stickColor={isDark ? p.stickDark : p.stickLight}
            />
          </div>
        ))}
      </div>

      {/* Top-Right Outlined Theme Toggle Pill */}
      <motion.button
        whileHover={{ scale: 1.04 }}
        whileTap={{ scale: 0.94 }}
        type="button"
        onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        className="fixed top-4 right-4 sm:top-5 sm:right-6 z-20 h-9 px-3.5 rounded-full bg-white/75 dark:bg-[#06291D]/85 backdrop-blur-xs border border-[#057A55]/45 dark:border-[#34D399]/75 hover:border-[#057A55] dark:hover:border-[#6EE7B7] hover:ring-2 hover:ring-[#34D399]/35 text-[#083D2D] dark:text-[#E6F8F0] text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
        title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
      >
        {isDark ? (
          <Sun className="w-3.5 h-3.5 text-[#E6F8F0]" />
        ) : (
          <Moon className="w-3.5 h-3.5 text-[#083D2D]" />
        )}
        <span>{isDark ? 'Light' : 'Dark'}</span>
      </motion.button>

      {/* Main Centered Storefront Sign-In Card */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-[392px] sm:max-w-[404px] rounded-[24px] overflow-hidden bg-white dark:bg-[#0A291F] shadow-[0_28px_72px_-18px_rgba(5,95,65,0.18)] dark:shadow-[0_32px_84px_-20px_rgba(0,0,0,0.72)] border border-emerald-900/[0.04] dark:border-[#164A38]/70 transition-colors duration-500"
      >
        {/* Forest-Emerald Storefront Banner with Scalloped Awning */}
        <div className="relative">
          <div className="px-6 pt-6 pb-4 sm:px-7 sm:pt-7 sm:pb-5 bg-gradient-to-br from-[#0FA378] via-[#077F5D] to-[#045E44] dark:from-[#0FA57A] dark:via-[#077858] dark:to-[#045840] text-white">
            <div className="flex items-center gap-3.5">
              <motion.div
                initial={{ rotate: -14, scale: 0.9 }}
                animate={{ rotate: -7, scale: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.12 }}
                className="w-12 h-12 rounded-2xl bg-white/10 border border-white/40 flex items-center justify-center shrink-0 shadow-xs"
              >
                <ShoppingBag className="w-5.5 h-5.5 text-white stroke-[2]" />
              </motion.div>
              <div className="min-w-0">
                <h1 className="text-[18px] sm:text-[19px] font-black tracking-tight uppercase leading-tight truncate">
                  {company?.companyName || 'VITTA INDUSTRIES'}
                </h1>
                <p className="text-[11px] sm:text-[11.5px] text-emerald-50/90 font-medium leading-snug mt-0.5 truncate">
                  B2B Online Ordering, Wishlist &amp; Quotation Portal
                </p>
              </div>
            </div>
          </div>
          <StorefrontAwningEdge isDark={isDark} />
        </div>

        {/* Card Form Body */}
        <div className="px-6 pt-4 pb-6 sm:px-7 sm:pt-5 sm:pb-7">
          {autoToken && loading ? (
            <div className="py-10 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#067154] dark:text-[#34D399] mx-auto" />
              <p className="text-xs font-bold text-[#0F2A22] dark:text-[#E6F8F0]">
                Signing you in via secure portal link...
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <h2 className="text-[15.5px] sm:text-[16px] font-extrabold tracking-tight text-[#0A1F18] dark:text-[#F0FDF8]">
                  Customer Portal Sign In
                </h2>
                <p className="text-[11.5px] sm:text-[12px] text-[#5B6E68] dark:text-[#8FB1A5] leading-relaxed mt-1">
                  Browse products, manage your wishlist, place orders and track delivery live.
                </p>
              </div>

              <AnimatePresence mode="wait">
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18 }}
                    className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-[11.5px] font-semibold text-rose-700 dark:text-rose-300"
                    role="alert"
                  >
                    {error}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Username Field */}
              <div className="space-y-1.5">
                <label
                  htmlFor="cp-login-username"
                  className="block text-[11.5px] font-bold text-[#10261F] dark:text-[#E2F5EE]"
                >
                  Customer Username
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#3D524C] dark:text-[#C4E3D7] pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="cp-login-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#EEF2F1] dark:bg-[#173F31] text-[13px] font-medium text-[#0B1F19] dark:text-white placeholder:text-[#7D918B] dark:placeholder:text-[#73998B] outline-none border border-transparent focus:border-[#077F5D]/45 dark:focus:border-[#34D399]/60 focus:bg-white dark:focus:bg-[#1A4737] focus:ring-2 focus:ring-[#077F5D]/20 dark:focus:ring-[#34D399]/25 transition-all"
                  />
                </div>
              </div>

              {/* Password Field with Eye Toggle */}
              <div className="space-y-1.5">
                <label
                  htmlFor="cp-login-password"
                  className="block text-[11.5px] font-bold text-[#10261F] dark:text-[#E2F5EE]"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#3D524C] dark:text-[#C4E3D7] pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="cp-login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#EEF2F1] dark:bg-[#173F31] text-[13px] font-medium text-[#0B1F19] dark:text-white placeholder:text-[#7D918B] dark:placeholder:text-[#73998B] outline-none border border-transparent focus:border-[#077F5D]/45 dark:focus:border-[#34D399]/60 focus:bg-white dark:focus:bg-[#1A4737] focus:ring-2 focus:ring-[#077F5D]/20 dark:focus:ring-[#34D399]/25 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[#3D524C] dark:text-[#C4E3D7] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Primary CTA */}
              <div className="pt-1.5">
                <motion.button
                  whileHover={{ y: loading ? 0 : -1 }}
                  whileTap={{ scale: loading ? 1 : 0.985 }}
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-xl bg-[#055B41] hover:bg-[#044A35] dark:bg-[#0C7C58] dark:hover:bg-[#109168] text-white font-bold text-[13px] inline-flex items-center justify-center gap-2 shadow-sm hover:shadow-md transition-all cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Sign In to Storefront</span>
                </motion.button>
              </div>

              {/* Security Footer */}
              <div className="pt-1 flex items-center justify-center gap-1.5 text-[10.5px] sm:text-[11px] text-[#667872] dark:text-[#7E9F93] text-center">
                <Shield className="w-3.5 h-3.5 shrink-0 stroke-[1.8]" aria-hidden="true" />
                <span>Secured by Cashfree Verified Payments (QR, UPI, Cards)</span>
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </div>
  );
}
