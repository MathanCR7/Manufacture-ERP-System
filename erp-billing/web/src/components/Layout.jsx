import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  Users,
  Tags,
  Server,
  FileText,
  CreditCard,
  ShieldCheck,
  Percent,
  ReceiptText,
  Sparkles,
  Scale,
  LogOut,
  Menu,
  X,
  Search,
  Sun,
  Moon,
  Bell,
  ChevronDown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../lib/api';
import { GlobalSearchModal } from './GlobalSearchModal';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/users', label: 'Users', icon: Users },
  { to: '/roles', label: 'Roles & Pricing', icon: Tags },
  { to: '/discounts', label: 'Discounts & Rules', icon: Percent },
  { to: '/billing', label: 'Billing & Invoices', icon: FileText },
  { to: '/payment-advice', label: 'Payment Advice', icon: ReceiptText },
  { to: '/payments', label: 'Payments', icon: CreditCard },
  { to: '/compliance', label: 'GST & Dunning', icon: Scale },
  { to: '/pricing', label: 'Pricing & Plans', icon: Sparkles },
  { to: '/erps', label: 'ERP Hosting', icon: Server },
  { to: '/audit-logs', label: 'Audit Logs', icon: ShieldCheck },
];

export function Layout() {
  const { admin, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);
  const profileRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  const currentNav =
    NAV_ITEMS.find((n) => (n.end ? location.pathname === '/' : location.pathname.startsWith(n.to))) ||
    NAV_ITEMS[0];

  const initials = String(admin?.displayName || admin?.username || 'A')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    api
      .get('/dashboard')
      .then((res) => {
        const k = res.data?.kpis || {};
        setAlertCount(Number(k.overdueCount || 0) + Number((res.data?.upcomingRenewals || []).length));
      })
      .catch(() => {});
  }, [location.pathname]);

  const renderLinks = (onNavigate) => (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-4">
      {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
              isActive
                ? 'bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-md shadow-brand-600/25'
                : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 transition-colors duration-200 dark:bg-slate-950">
      {/* FIXED Desktop Sidebar (never scrolls with page) — NO logout button here */}
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-slate-800/80 bg-slate-900 text-white lg:flex">
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 text-sm font-extrabold text-white shadow-lg shadow-brand-600/30">
            EB
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-tight">ERP Billing Console</div>
            <div className="truncate text-[11px] text-slate-400">Central License Portal</div>
          </div>
        </div>

        {renderLinks()}

        <div className="shrink-0 border-t border-slate-800 px-5 py-3.5 text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="font-medium text-slate-300">Central DB Connected</span>
          </div>
          <div className="mt-1 text-slate-500">Multi-ERP Billing v3.0</div>
        </div>
      </aside>

      {/* Mobile slide-over drawer — NO logout button here either */}
      {drawerOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col bg-slate-900 text-white shadow-2xl">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800 px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-indigo-600 text-xs font-extrabold">
                  EB
                </div>
                <span className="text-sm font-bold">ERP Billing Console</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setDrawerOpen(false))}
            <div className="shrink-0 border-t border-slate-800 px-4 py-3 text-[11px] text-slate-400">
              Multi-ERP Billing v3.0
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area offset right of fixed sidebar on desktop */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        {/* Sticky Attractive Top Header */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur transition-colors duration-200 dark:border-slate-800 dark:bg-slate-900/95 lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-bold text-slate-900 dark:text-slate-100 sm:text-lg">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Global Search Pill (matches reference screenshot) */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-10 items-center gap-2 rounded-full border border-slate-200/80 bg-slate-100/90 px-3 text-sm text-slate-500 transition hover:border-brand-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-slate-600 sm:w-56 md:w-72"
              aria-label="Global search"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden flex-1 truncate text-left sm:inline">Search anything…</span>
              <kbd className="hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 shadow-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400 sm:inline">
                Ctrl+K
              </kbd>
            </button>

            <span className="hidden h-6 w-px bg-slate-200 dark:bg-slate-700 sm:block" />

            {/* Light / Dark Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 dark:text-amber-300 dark:hover:bg-slate-800"
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Light mode' : 'Dark mode'}
            >
              {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>

            {/* Alerts Bell */}
            <button
              type="button"
              onClick={() => navigate('/billing')}
              className="relative flex h-10 w-10 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Billing alerts"
              title="View overdue & renewal alerts"
            >
              <Bell className="h-5 w-5" />
              {alertCount > 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-2.5 w-2.5 rounded-full bg-indigo-600 ring-2 ring-white dark:ring-slate-900" />
              )}
            </button>

            {/* Profile Avatar Dropdown (houses Sign Out) */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((p) => !p)}
                className="flex items-center gap-2 rounded-full border border-slate-200 bg-white p-1 pr-2.5 transition hover:border-brand-300 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-slate-600"
                aria-label="Open profile menu"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-indigo-600 text-xs font-extrabold text-white shadow-sm">
                  {initials}
                </div>
                <span className="hidden max-w-[100px] truncate text-xs font-semibold text-slate-800 dark:text-slate-100 md:inline">
                  {admin?.displayName || admin?.username}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 md:inline" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="border-b border-slate-100 bg-slate-50 px-4 py-3.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-indigo-600 text-sm font-extrabold text-white">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                          {admin?.displayName || admin?.username}
                        </div>
                        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                          @{admin?.username} • Admin
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="p-1.5">
                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-500" />}
                      {isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
