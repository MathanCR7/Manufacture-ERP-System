import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Printer,
  CheckCircle2,
  ShieldCheck,
  Database,
  Server,
  Layers,
  Code2,
  MessageCircle,
  Mail,
  Calculator,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';

const SUBSYSTEMS = [
  { name: 'Production & Batching', loc: '94,720', apis: 134, tables: 36, range: '₹4.5L – ₹6.5L', pct: 100, color: 'bg-blue-600' },
  { name: 'Finance, GST & Banking', loc: '53,077', apis: 86, tables: 22, range: '₹3.0L – ₹4.5L', pct: 72, color: 'bg-indigo-600' },
  { name: 'Purchase, GRN, RM & Lab QC', loc: '79,680', apis: 100, tables: 28, range: '₹2.75L – ₹4.0L', pct: 64, color: 'bg-cyan-600' },
  { name: 'CRM Suite (Add-on)', loc: '27,884', apis: 110, tables: 23, range: '₹1.75L – ₹2.5L', pct: 40, color: 'bg-violet-600' },
  { name: 'Sales, Parties & Portal', loc: '29,171', apis: 44, tables: 18, range: '₹1.5L – ₹2.25L', pct: 36, color: 'bg-emerald-600' },
  { name: 'Dashboards, Reports, SSE & Auth', loc: '147,100', apis: 129, tables: 20, range: '₹1.75L – ₹2.5L', pct: 40, color: 'bg-slate-600' },
  { name: 'Asset Management', loc: '22,159', apis: 68, tables: 12, range: '₹1.25L – ₹1.75L', pct: 28, color: 'bg-amber-600' },
  { name: 'HRM Suite (Add-on)', loc: '13,200', apis: 91, tables: 21, range: '₹1.25L – ₹1.8L', pct: 29, color: 'bg-pink-600' },
  { name: 'Central Billing Portal', loc: '15,799', apis: 61, tables: 14, range: '₹1.25L – ₹1.75L', pct: 28, color: 'bg-sky-600' },
];

const AI_ROLES = {
  MAIN_ADMIN: 999,
  SUPERVISOR: 749,
  PURCHASE_ACCOUNTANT: 599,
  SALES_TEAM: 549,
  MATERIALS_RECEIVER: 449,
  LAB_ASSISTANT: 449,
  PRODUCTION_STAFF: 399,
  DELIVERY_STAFF: 299,
};

const BUYOUT_ROWS = [
  { name: 'Core ERP Perpetual', desc: 'Single-company hosted deploy, no HRM/CRM, no resale', exGst: 350000, amc: '15%/yr (₹52,500)' },
  { name: 'Core + HRM Perpetual', desc: 'Single company + full HRM suite (21 models, 91 APIs)', exGst: 425000, amc: '15%/yr (₹63,750)' },
  { name: 'Core + CRM Perpetual', desc: 'Single company + full CRM & Drive sync (23 models)', exGst: 450000, amc: '15%/yr (₹67,500)' },
  { name: 'Full Suite Perpetual', desc: 'Core + HRM + CRM + Customer Portal + Billing Console', exGst: 550000, amc: '15%/yr (₹82,500)', highlight: true },
  { name: 'Non-Exclusive Source License', desc: 'Internal enterprise use, repo access, no resale rights', exGst: 1100000, amc: 'Optional 18%/yr' },
  { name: 'Exclusive Source IP Buyout', desc: 'Full IP transfer: 482,790 LOC, 194 models, 823 APIs', exGst: 2250000, amc: 'Quoted separately' },
  { name: 'Setup, Migration & Training', desc: 'VPS, SSL, data import, role setup & staff training', exGst: 50000, amc: 'One-time fee' },
];

export function ProposalPage() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/plans/public').then((res) => setData(res.data)).catch(() => {});
  }, []);

  const gst = Number(data?.stats?.gstPercent ?? 18);
  const roles = data?.roles || [];
  const brand = data?.brand || { name: 'Leonex ERP Billing', email: 'mathansethupathy@gmail.com', phone: '9360163523', whatsapp: '9360163523' };

  const curMo = roles.reduce((s, r) => s + (r.monthlyPricePaise / 100) * (r.activeSeatCount || 0), 0);
  const aiMo = roles.reduce((s, r) => s + (AI_ROLES[r.code] || 299) * (r.activeSeatCount || 0), 0);
  const totalSeats = roles.reduce((s, r) => s + (r.activeSeatCount || 0), 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 lg:px-8">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-blue-900 p-6 text-white shadow-2xl sm:p-10">
          <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                Mobile &amp; Print-Ready Valuation Brochure • Live DB Synced
              </div>
              <h1 className="text-2xl font-black tracking-tight sm:text-4xl">
                Manufacturing ERP + Central Billing Suite
              </h1>
              <p className="text-sm text-indigo-100/90 sm:text-base">
                Complete technical audit, role-wise SaaS pricing, HRM &amp; CRM add-ons, advance discounts (up to 22%), and one-time purchase guide — responsive across phone, tablet, laptop &amp; desktop.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <a
                  href="/api/plans/proposal-pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg transition hover:bg-amber-300"
                >
                  <Download className="h-4 w-4" />
                  Download 4-Page PDF
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="no-print inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <Printer className="h-4 w-4" />
                  Print / Save PDF
                </button>
                <Link
                  to="/plans"
                  className="no-print inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <Calculator className="h-4 w-4" />
                  Live Calculator
                </Link>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:min-w-[270px]">
              {[
                { icon: Code2, val: '482,790', lbl: 'Lines of Code' },
                { icon: Database, val: '194', lbl: 'Prisma DB Models' },
                { icon: Server, val: '823', lbl: 'REST APIs' },
                { icon: Layers, val: '141', lbl: 'UI Pages (705 commits)' },
              ].map(({ icon: Icon, val, lbl }) => (
                <div key={lbl} className="rounded-2xl border border-white/10 bg-white/10 p-3.5 backdrop-blur">
                  <Icon className="h-4 w-4 text-sky-300" />
                  <div className="tabular-nums mt-1.5 text-xl font-extrabold">{val}</div>
                  <div className="text-[11px] text-indigo-100/80">{lbl}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing Tier Cards */}
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold tracking-tight sm:text-xl">Recommended Commercial Packages</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                badge: 'STARTER',
                title: 'Core ERP (Live Intro)',
                price: curMo ? formatINR(curMo * 100) : '₹2,990',
                sub: `/mo + GST (${totalSeats || 10} seats)`,
                items: ['Production & Batching', 'Purchase, GRN & Lab QC', 'Finance, GST & Banking', 'OTP Auth & License API'],
                cls: 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
              },
              {
                badge: 'GROWTH',
                title: 'Core + HRM + CRM',
                price: curMo ? formatINR((curMo + 2500) * 100) : '₹5,490',
                sub: `/mo + GST (${totalSeats || 10} seats)`,
                items: ['Everything in Core ERP', 'HRM Attendance & Leave', 'CRM Pipeline & Drive Sync', 'Up to 22% 3-Yr Savings'],
                cls: 'border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/30',
              },
              {
                badge: 'MOST POPULAR',
                title: 'Full Suite (AI Standard)',
                price: aiMo ? formatINR((aiMo + 3500) * 100) : '₹9,740',
                sub: `/mo + GST (${totalSeats || 10} seats)`,
                items: ['Value-based role pricing', 'Full HRM + CRM Suites', 'Customer & Billing Portals', 'Priority SLA & Backups'],
                cls: 'border-blue-600 bg-slate-900 text-white shadow-xl',
                dark: true,
              },
              {
                badge: 'ONE-TIME',
                title: 'Perpetual Full Suite',
                price: '₹5.5L',
                sub: 'one-time + 18% GST',
                items: ['Single-company deploy', 'Core + HRM + CRM + Portals', 'Central Billing included', 'Optional 15%/yr AMC'],
                cls: 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30',
              },
            ].map((card) => (
              <div key={card.title} className={`flex flex-col rounded-2xl border p-5 ${card.cls}`}>
                <span className={`w-fit rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${card.dark ? 'bg-amber-400 text-slate-950' : 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200'}`}>
                  {card.badge}
                </span>
                <h3 className="mt-3 text-base font-bold">{card.title}</h3>
                <div className={`tabular-nums mt-1 text-2xl font-black ${card.dark ? 'text-sky-400' : 'text-blue-700 dark:text-sky-400'}`}>
                  {card.price}
                </div>
                <div className={`text-xs ${card.dark ? 'text-slate-400' : 'text-slate-500'}`}>{card.sub}</div>
                <ul className="mt-4 space-y-2 text-xs">
                  {card.items.map((it) => (
                    <li key={it} className="flex items-start gap-2">
                      <CheckCircle2 className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${card.dark ? 'text-amber-300' : 'text-emerald-600'}`} />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Visual Engineering Audit Bars */}
        <section className="card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold">Engineering Replacement Valuation</h2>
              <p className="text-xs text-slate-500">Build-from-scratch cost: ₹19,00,000 – ₹27,55,000 (mid-point ₹22,50,000 ex-GST)</p>
            </div>
            <ShieldCheck className="h-5 w-5 text-blue-600" />
          </div>
          <div className="space-y-3">
            {SUBSYSTEMS.map((s) => (
              <div key={s.name} className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">{s.name} <span className="font-normal text-slate-400">({s.loc} LOC • {s.apis} APIs • {s.tables} tables)</span></span>
                  <span className="tabular-nums font-bold">{s.range}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className={`h-full rounded-full ${s.color}`} style={{ width: `${s.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* One-Time & Buyout Table (Cards on Mobile) */}
        <section className="card overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-lg font-extrabold">One-Time Purchase, Source Buyout &amp; AMC</h2>
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-xs font-semibold uppercase text-slate-100">
                <tr>
                  <th className="px-4 py-3">Option</th>
                  <th className="px-4 py-3">Included</th>
                  <th className="px-4 py-3 text-right">Ex-GST</th>
                  <th className="px-4 py-3 text-right">Incl. {gst}% GST</th>
                  <th className="px-4 py-3 text-right">AMC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {BUYOUT_ROWS.map((r) => (
                  <tr key={r.name} className={r.highlight ? 'bg-blue-50 font-semibold dark:bg-blue-950/30' : ''}>
                    <td className="px-4 py-3 font-bold">{r.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{r.desc}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.exGst * 100)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold">{formatINR(r.exGst * (1 + gst / 100) * 100)}</td>
                    <td className="px-4 py-3 text-right text-xs">{r.amc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
            {BUYOUT_ROWS.map((r) => (
              <div key={r.name} className={`space-y-1 p-4 ${r.highlight ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-bold text-sm">{r.name}</span>
                  <span className="tabular-nums font-extrabold text-blue-700 dark:text-sky-400">{formatINR(r.exGst * 100)}</span>
                </div>
                <p className="text-xs text-slate-500">{r.desc}</p>
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Incl. {gst}% GST: {formatINR(r.exGst * (1 + gst / 100) * 100)}</span>
                  <span>{r.amc}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Contact CTA */}
        <section className="rounded-3xl bg-slate-900 p-6 text-white sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-400">Ready to Get Started?</div>
              <h2 className="mt-1 text-xl font-black sm:text-2xl">Schedule a Live Demo or Custom Quote</h2>
              <p className="mt-1 text-xs text-slate-300">
                {brand.email} • +91 {brand.phone}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <a
                href={`https://wa.me/91${String(brand.whatsapp).replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent('Hello, I viewed the ERP Pricing Proposal and would like a demo / quote.')}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-400"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </a>
              <a
                href={`mailto:${brand.email}?subject=${encodeURIComponent('ERP Demo / Quotation Request')}`}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-500"
              >
                <Mail className="h-4 w-4" />
                Email Sales
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
