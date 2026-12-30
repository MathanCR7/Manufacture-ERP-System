import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLogin } from '../hooks/useLogin';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock,
  Mail,
  ChevronRight,
  Factory,
  ShieldCheck,
  Eye,
  EyeOff,
  Phone,
  MessageCircle,
  X,
  AlertTriangle,
  Building2,
  User,
  ShoppingCart,
  Boxes,
  CreditCard,
  Handshake,
  Users,
} from 'lucide-react';
import { getRedirectPathByRole } from '@/app/store/authStore';

const DEFAULT_SUPPORT_CONTACT = {
  email: 'mathansethupathy@gmail.com',
  phone: '9360163523',
  whatsapp: '9360163523',
};

const isRenewalOrDeactivationCode = (code) =>
  code === 'ACCOUNT_DEACTIVATED' || String(code || '').startsWith('BILLING_');

const formatWhatsAppHref = (contact, text) => {
  const digits = String(contact?.whatsapp || contact?.phone || DEFAULT_SUPPORT_CONTACT.whatsapp).replace(/\D/g, '');
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
};

const formatPhoneDisplay = (phone) => {
  const digits = String(phone || DEFAULT_SUPPORT_CONTACT.phone).replace(/\D/g, '').slice(-10);
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  return phone || `+91 ${DEFAULT_SUPPORT_CONTACT.phone}`;
};

const FEATURES = [
  { icon: ShoppingCart, title: 'Purchase Order', desc: 'Vendors, POs & GRN flow' },
  { icon: Boxes, title: 'Inventory', desc: 'Real-time stock & batches' },
  { icon: Factory, title: 'Production', desc: 'Floor batches & QC checks' },
  { icon: CreditCard, title: 'Sales & Payment Gateway', desc: 'Orders, GST & online pay' },
  { icon: Handshake, title: 'CRM Module', desc: 'Leads, deals & follow-ups' },
  { icon: Users, title: 'HRM Module', desc: 'Attendance, leave & staff' },
];

const LoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [focusedInput, setFocusedInput] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const [sessionCode, setSessionCode] = useState('');
  const [sessionContact, setSessionContact] = useState(DEFAULT_SUPPORT_CONTACT);
  const [showContactModal, setShowContactModal] = useState(false);
  const [reqCompany, setReqCompany] = useState('');
  const [reqUsername, setReqUsername] = useState('');
  const [reqMobile, setReqMobile] = useState('');
  const [reqSubmitted, setReqSubmitted] = useState(false);

  useEffect(() => {
    try {
      const reason = sessionStorage.getItem('leonex_logout_reason');
      const code = sessionStorage.getItem('leonex_logout_code') || '';
      const rawContact = sessionStorage.getItem('leonex_logout_contact');
      if (reason) setSessionNotice(reason);
      if (code) setSessionCode(code);
      if (rawContact) {
        const parsed = JSON.parse(rawContact);
        if (parsed && typeof parsed === 'object') {
          setSessionContact({ ...DEFAULT_SUPPORT_CONTACT, ...parsed });
        }
      }
    } catch {}
  }, []);

  const { mutateAsync, isLoading, error, errorCode, errorContact } = useLogin();
  const navigate = useNavigate();

  const activeCode = error ? errorCode : sessionCode;
  const activeMessage = error || sessionNotice;
  const activeContact = (error ? errorContact : sessionContact) || DEFAULT_SUPPORT_CONTACT;
  const showRenewalActions = isRenewalOrDeactivationCode(activeCode);
  const isBillingBlock = String(activeCode || '').startsWith('BILLING_');

  const openContactModal = () => {
    if (!reqUsername && email.trim()) setReqUsername(email.trim());
    setReqSubmitted(false);
    setShowContactModal(true);
  };

  const buildRenewalBody = () => {
    const lines = [
      'Hello Administrator,',
      '',
      'I would like to request account renewal / reactivation.',
      '',
      `Company Name: ${reqCompany.trim() || '-'}`,
      `Username: ${reqUsername.trim() || email.trim() || '-'}`,
      `Mobile Number: ${reqMobile.trim() || '-'}`,
      activeMessage ? `Status / Reason: ${activeMessage}` : '',
      '',
      'Please review and reactivate my access. Thank you.',
    ];
    return lines.filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n');
  };

  const handleRenewalMailSubmit = (e) => {
    e.preventDefault();
    const subject = 'Account Renewal Request';
    const body = buildRenewalBody();
    const mailtoUrl = `mailto:${activeContact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setReqSubmitted(true);
    window.location.href = mailtoUrl;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await mutateAsync({ email, password });
      setIsExiting(true);
      setTimeout(() => {
        const dest = getRedirectPathByRole(data?.user?.role);
        navigate(dest);
      }, 450);
    } catch {
      // Handled by useLogin hook
    }
  };

  return (
    <div className="fixed inset-0 h-[100dvh] w-full overflow-y-auto md:overflow-hidden bg-slate-950 text-slate-200 selection:bg-indigo-500/30 font-sans flex flex-col justify-between px-4 sm:px-6 lg:px-10 py-3 sm:py-4 [color-scheme:dark]">
      {/* Dark autofill styling so saved credentials match the glassmorphic card */}
      <style>{`
        .erp-login-input:-webkit-autofill,
        .erp-login-input:-webkit-autofill:hover,
        .erp-login-input:-webkit-autofill:focus {
          -webkit-text-fill-color: #f1f5f9 !important;
          -webkit-box-shadow: 0 0 0 1000px #0b1120 inset !important;
          box-shadow: 0 0 0 1000px #0b1120 inset !important;
          caret-color: #f1f5f9;
          transition: background-color 9999s ease-in-out 0s;
        }
      `}</style>

      {/* Ambient Background Orbs */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <motion.div
          animate={{ x: [0, 70, 0], y: [0, -35, 0], scale: [1, 1.15, 1] }}
          transition={{ duration: 15, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute top-1/4 left-1/4 w-[32rem] h-[32rem] bg-indigo-600/20 rounded-full blur-[110px] mix-blend-screen"
        />
        <motion.div
          animate={{ x: [0, -60, 0], y: [0, 40, 0], scale: [1, 1.2, 1] }}
          transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
          className="absolute bottom-1/4 right-1/4 w-[28rem] h-[28rem] bg-violet-600/20 rounded-full blur-[110px] mix-blend-screen"
        />
        <motion.div
          animate={{ x: [0, 35, 0], y: [0, 60, 0], scale: [1, 1.1, 1] }}
          transition={{ duration: 20, repeat: Infinity, ease: 'easeInOut', delay: 5 }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[36rem] h-[36rem] bg-cyan-600/10 rounded-full blur-[130px] mix-blend-screen"
        />
      </div>

      {/* Subtle Grid Pattern Overlay */}
      <div className="fixed inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHZpZXdCb3g9IjAgMCA2MCA2MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBmaWxsPSJub25lIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiPjxwYXRoIGQ9Ik0zNiAzNHYtNGgtMnY0aC00djJoNHY0aDJ2LTRoNHYtMmgtNHzmMC0zMFYwaC0ydjRoLTR2Mmg0djRoMnYtNGg0VjRoLTR6bS0zMCAwVjBoLTJ2NGgtNHYyaDR2NGgydi00aDRWNGgtNHptMCAzMHYtNGgtMnY0aC00djJoNHY0aDJ2LTRoNHYtMmgtNHoiIGZpbGw9IiM5QzkyQTMiIGZpbGwtb3BhY2l0eT0iMC4wNSIvPjwvZz48L3N2Zz4=')] opacity-40 pointer-events-none" />

      {/* Centered Content Area (fits cleanly inside one viewport without scrolling) */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{
          opacity: isExiting ? 0 : 1,
          scale: isExiting ? 1.03 : 1,
          filter: isExiting ? 'blur(8px)' : 'blur(0px)',
        }}
        transition={{ duration: 0.45, ease: 'easeInOut' }}
        className="relative z-10 flex-1 min-h-0 w-full max-w-[1160px] mx-auto flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14 my-auto py-2"
      >
        {/* Left Side: Branding / Value Highlights */}
        <motion.div
          initial={{ opacity: 0, x: -30 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.65, ease: 'easeOut', delay: 0.05 }}
          className="hidden lg:flex flex-col flex-1 min-w-0 max-w-xl"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-500/10 border border-indigo-400/25 w-fit mb-3.5 backdrop-blur-md">
            <Building2 className="w-3.5 h-3.5 text-indigo-300" />
            <span className="text-[11px] font-bold tracking-wider uppercase text-indigo-200">
              VITTA INDUSTRIES
            </span>
          </div>

          <h1 className="text-4xl xl:text-[2.75rem] font-black text-white leading-[1.08] tracking-tight mb-3">
            Manufacturing{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-violet-400 to-cyan-400">
              ERP
            </span>
          </h1>

          <p className="text-sm text-slate-400 leading-relaxed mb-5 max-w-md font-light">
            Unified platform for Purchase Order, Inventory, Production, Sales with Payment Gateway, CRM, and HRM operations.
          </p>

          <div className="grid grid-cols-2 gap-x-5 gap-y-3.5 max-w-lg">
            {FEATURES.map((feature, i) => (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.16 + i * 0.06 }}
                className="flex items-start gap-2.5 group"
              >
                <div className="p-2 rounded-xl bg-white/5 border border-white/10 backdrop-blur-sm text-indigo-400 group-hover:bg-indigo-500/15 group-hover:text-indigo-300 transition-colors shrink-0">
                  <feature.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-200 text-[13px] leading-tight">{feature.title}</h3>
                  <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{feature.desc}</p>
                </div>
              </motion.div>
            ))}
          </div>

          <div className="mt-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-400/25 w-fit backdrop-blur-md">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-semibold text-emerald-200">
              Secured by Cashfree
            </span>
            <span className="text-[10px] text-emerald-400/80">• UPI, QR, Cards &amp; Net Banking</span>
          </div>
        </motion.div>

        {/* Right Side: Compact Fixed-Fit Login Card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.12, ease: 'easeOut' }}
          className="w-full max-w-[390px] lg:ml-auto shrink-0"
        >
          <div className="relative group">
            <div className="absolute -inset-0.5 bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-500 rounded-3xl blur-xl opacity-25 group-hover:opacity-40 transition duration-700" />

            <div className="relative bg-slate-900/85 backdrop-blur-2xl border border-white/10 rounded-3xl px-5 py-5 sm:px-7 sm:py-6 shadow-2xl overflow-hidden">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-[1px] bg-gradient-to-r from-transparent via-white/25 to-transparent" />
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-1/2 h-8 bg-indigo-500/20 blur-2xl rounded-full pointer-events-none" />

              {/* Compact Header */}
              <div className="text-center mb-4 relative z-10">
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 mb-2 shadow-[0_0_24px_rgba(99,102,241,0.45)] border border-white/15">
                  <Factory className="w-5 h-5 text-white" />
                </div>
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300 mb-0.5">
                  VITTA INDUSTRIES • Manufacturing ERP
                </div>
                <h2 className="text-xl font-bold text-white tracking-tight">Welcome Back</h2>
                <p className="text-slate-400 text-xs mt-0.5">Enter your credentials to access your workspace</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3 relative z-10">
                <AnimatePresence initial={false}>
                  {activeMessage && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className={`p-2.5 rounded-xl text-xs border overflow-hidden ${
                        showRenewalActions
                          ? 'bg-red-500/10 border-red-500/30 text-red-200'
                          : error
                          ? 'bg-red-500/10 border-red-500/20 text-red-400'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {showRenewalActions ? (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                        ) : error ? (
                          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                        ) : (
                          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                        )}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {showRenewalActions && (
                            <p className="font-bold text-red-300 text-[10px] uppercase tracking-wider leading-none">
                              {isBillingBlock ? 'Subscription Renewal Required' : 'Account Deactivated'}
                            </p>
                          )}
                          <p className="text-[11px] leading-snug">{activeMessage}</p>
                          {showRenewalActions && (
                            <div className="pt-0.5 space-y-1.5">
                              <button
                                type="button"
                                onClick={openContactModal}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                <Mail className="w-3 h-3" />
                                Click here to contact administrator
                              </button>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                                <a
                                  href={`tel:+91${String(activeContact.phone).replace(/\D/g, '').slice(-10)}`}
                                  className="inline-flex items-center gap-1 hover:text-white transition-colors"
                                >
                                  <Phone className="w-3 h-3 text-indigo-400" />
                                  {formatPhoneDisplay(activeContact.phone)}
                                </a>
                                <a
                                  href={formatWhatsAppHref(
                                    activeContact,
                                    `Hello Administrator, my ERP account is deactivated / needs renewal. Username: ${email.trim() || '-'}`
                                  )}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 transition-colors"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  WhatsApp
                                </a>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="space-y-3">
                  <div>
                    <label htmlFor="login-identifier" className="block text-xs font-medium text-slate-300 mb-1 ml-0.5">
                      Work Email or Username
                    </label>
                    <div className="relative">
                      <div
                        className={`absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none transition-colors duration-200 ${
                          focusedInput === 'email' ? 'text-indigo-400' : 'text-slate-500'
                        }`}
                      >
                        <Mail className="h-4 w-4" />
                      </div>
                      <input
                        id="login-identifier"
                        type="text"
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onFocus={() => setFocusedInput('email')}
                        onBlur={() => setFocusedInput(null)}
                        required
                        placeholder="sales_staff or name@kulfierp.com"
                        className="erp-login-input w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-950/75 border border-white/10 rounded-xl text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-all hover:bg-slate-950/90"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="login-password" className="block text-xs font-medium text-slate-300 ml-0.5">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={openContactModal}
                        className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <div
                        className={`absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none transition-colors duration-200 ${
                          focusedInput === 'password' ? 'text-indigo-400' : 'text-slate-500'
                        }`}
                      >
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onFocus={() => setFocusedInput('password')}
                        onBlur={() => setFocusedInput(null)}
                        required
                        placeholder="••••••••"
                        className="erp-login-input w-full pl-10 pr-10 py-2.5 text-sm bg-slate-950/75 border border-white/10 rounded-xl text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-all hover:bg-slate-950/90"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-indigo-400 transition-colors cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center pt-0.5">
                  <input
                    id="remember-me"
                    type="checkbox"
                    className="w-3.5 h-3.5 rounded border-white/15 bg-slate-950/70 text-indigo-500 focus:ring-indigo-500/50 focus:ring-offset-0 cursor-pointer"
                  />
                  <label
                    htmlFor="remember-me"
                    className="ml-2 block text-xs text-slate-400 cursor-pointer select-none hover:text-slate-300 transition-colors"
                  >
                    Remember me for 30 days
                  </label>
                </div>

                <motion.button
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  type="submit"
                  disabled={isLoading}
                  className="relative w-full flex items-center justify-center py-2.5 px-6 text-sm font-semibold rounded-xl text-white bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-900 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_24px_rgba(99,102,241,0.35)] hover:shadow-[0_0_32px_rgba(99,102,241,0.5)] transition-all duration-200 group overflow-hidden cursor-pointer"
                >
                  <div className="absolute inset-0 bg-white/15 h-1/2 pointer-events-none rounded-t-xl" />
                  {isLoading ? (
                    <span className="flex items-center gap-2 relative z-10">
                      <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Authenticating...
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 relative z-10">
                      Sign in to workspace
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </span>
                  )}
                </motion.button>
              </form>

              <div className="mt-4 pt-3 border-t border-white/10 text-center relative z-10 space-y-2">
                <p className="text-[11px] text-slate-500">
                  Having trouble logging in?{' '}
                  <button
                    type="button"
                    onClick={openContactModal}
                    className="font-medium text-slate-300 hover:text-white transition-colors border-b border-transparent hover:border-white cursor-pointer"
                  >
                    Contact System Administrator
                  </button>
                </p>
                <div className="inline-flex items-center justify-center gap-1.5 text-[10.5px] font-semibold text-emerald-300/90">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Secured by Cashfree</span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Contact / Account Renewal Request Modal */}
      <AnimatePresence>
        {showContactModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            onClick={() => setShowContactModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-slate-900 border border-white/10 rounded-2xl p-5 shadow-2xl text-slate-200"
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-base font-bold text-white">Account Renewal Request</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Send your details to <span className="text-indigo-300">{activeContact.email}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowContactModal(false)}
                  aria-label="Close modal"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleRenewalMailSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Company Name *</label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={reqCompany}
                      onChange={(e) => setReqCompany(e.target.value)}
                      placeholder="e.g. VITTA INDUSTRIES"
                      className="erp-login-input w-full pl-9 pr-3 py-2 bg-slate-950/70 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Username *</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={reqUsername}
                      onChange={(e) => setReqUsername(e.target.value)}
                      placeholder="Your ERP username or email"
                      className="erp-login-input w-full pl-9 pr-3 py-2 bg-slate-950/70 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Mobile Number *</label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      required
                      value={reqMobile}
                      onChange={(e) => setReqMobile(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="erp-login-input w-full pl-9 pr-3 py-2 bg-slate-950/70 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                </div>

                {reqSubmitted && (
                  <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
                    Your email client has been opened with subject &ldquo;Account Renewal Request&rdquo;. If it did not open, email <strong>{activeContact.email}</strong> or use WhatsApp below.
                  </p>
                )}

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Open Email Request
                  </button>
                  <a
                    href={formatWhatsAppHref(
                      activeContact,
                      `Account Renewal Request\nCompany Name: ${reqCompany.trim() || '-'}\nUsername: ${reqUsername.trim() || email.trim() || '-'}\nMobile Number: ${reqMobile.trim() || '-'}`
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>
                <p className="text-center text-[11px] text-slate-500">
                  Direct phone / WhatsApp:{' '}
                  <span className="text-slate-300">{formatPhoneDisplay(activeContact.phone)}</span>
                </p>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fixed Minimal Footer */}
      <div className="relative z-10 shrink-0 pt-2 text-center text-[11px] text-slate-600 hidden sm:block pointer-events-none">
        &copy; {new Date().getFullYear()} ERP. All rights reserved. Let&apos;s Build the Future.
      </div>
    </div>
  );
};

export default LoginPage;
