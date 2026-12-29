import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import useCompanyStore from '@/app/store/companyStore';
import { ShoppingBag, Lock, User, ArrowRight, Sparkles, Loader2, ShieldCheck, Sun, Moon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const THEME_KEY = 'cp_store_theme';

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
  const [loading, setLoading] = useState(Boolean(autoToken));
  const [error, setError] = useState('');

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  // Support auto-generated shareable login link: /customer-portal/login?token=...
  useEffect(() => {
    if (!autoToken) return;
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
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-slate-100 dark:from-slate-950 dark:via-[#06241D] dark:to-slate-950 flex items-center justify-center p-4 transition-colors relative">
      {/* Theme Toggle */}
      <button
        type="button"
        onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        className="fixed top-4 right-4 px-3 py-1.5 rounded-full bg-white/90 dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-800 shadow-sm text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:scale-105 transition-transform cursor-pointer"
        title="Toggle Dark / Light Theme"
      >
        {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-600" />}
        <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
      </button>

      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-emerald-200/70 dark:border-emerald-900/70 overflow-hidden">
        <div className="p-5 bg-gradient-to-r from-[#064E3B] via-[#047857] to-[#0D9488] text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-xs flex items-center justify-center border border-white/25">
              <ShoppingBag className="w-5.5 h-5.5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-black tracking-tight">{company?.companyName || 'Manufacturing ERP'}</h1>
              <p className="text-[11px] text-emerald-100 font-medium">B2B Online Ordering, Wishlist &amp; Quotation Portal</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {autoToken && loading ? (
            <div className="py-10 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-emerald-600 mx-auto" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Signing you in via secure portal link...</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Customer Portal Sign In
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Sign in with your username &amp; password to browse products, manage your wishlist, place orders, and track delivery live.
                </p>
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-[11px] font-bold">Customer Username</Label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    required
                    className="pl-9 h-9.5 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold">Password</Label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    required
                    className="pl-9 h-9.5 rounded-xl text-xs"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl bg-[#064E3B] hover:bg-[#047857] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-bold text-xs shadow-md cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                <span>Sign In to Storefront</span>
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-[10.5px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Secured by Cashfree Verified Payments (QR • UPI • Cards)</span>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
