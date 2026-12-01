import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import useCompanyStore from '@/app/store/companyStore';
import { ShoppingBag, Lock, User, ArrowRight, Sparkles, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function CustomerPortalLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const autoToken = searchParams.get('token');
  const setSession = useCustomerPortalStore((s) => s.setSession);
  const existingSessionToken = useCustomerPortalStore((s) => s.token);
  const company = useCompanyStore((s) => s.company);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(Boolean(autoToken));
  const [error, setError] = useState('');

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
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="p-6 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-xs flex items-center justify-center border border-white/20">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-tight">{company?.companyName || 'Manufacturing ERP'}</h1>
              <p className="text-xs text-indigo-100 font-medium">Customer Online Ordering &amp; Quotation Portal</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {autoToken && loading ? (
            <div className="py-10 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Signing you in via secure portal link...</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-indigo-600" /> Customer Portal Sign In
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sign in with your customer username &amp; password to browse end products, request quotations, and pay online.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Customer Username</Label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    required
                    className="pl-9 h-10 rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Password</Label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    required
                    className="pl-9 h-10 rounded-xl"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-500/20"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                <span>Sign In to Storefront</span>
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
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
