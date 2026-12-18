import { useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ShieldCheck } from 'lucide-react';
import type { BillingCycle, PlanInfo } from '../types.ts';
import { formatInr } from '../lib/format.ts';

interface LandingPageProps {
  onSignIn: (selectedPlan?: string) => void;
  signingIn: boolean;
  authError: string | null;
}

const HERO_IMG = '/src/assets/images/hero_construction_site_1797623272318.jpg';
const SUPERVISION_IMG = '/src/assets/images/feature_site_supervision_1797623272697.jpg';
const MATERIALS_IMG = '/src/assets/images/feature_material_yard_1797623272997.jpg';
const AVATAR_IMG = '/src/assets/images/avatar_contractor_owner_1797623273614.jpg';

const FAQS = [
  {
    q: 'Can my site supervisors use ContractorOS from an Android phone?',
    a: 'Yes. Every daily progress form, attendance sheet, expense entry, and material log is responsive and built for quick thumb entry on Android phones and tablets at the site.',
  },
  {
    q: 'How does the 14-day free trial and Razorpay billing work?',
    a: 'Every new organization starts with a 14-day free trial with no card required upfront. You can upgrade, switch between monthly and annual billing, or cancel anytime through Razorpay checkout.',
  },
  {
    q: 'Is my project, labour, and client data isolated from other contractors?',
    a: 'Yes. Every database table is scoped by organization ID and verified server-side on every API request so no business can access another business’s records.',
  },
  {
    q: 'Do GST invoices support partial payments and PDF export?',
    a: 'Yes. Generate numbered GST invoices with discounts and 0–28% GST slabs, download print-ready PDF invoices, and log partial UPI, cash, cheque, or bank transfer payments automatically.',
  },
];

const FALLBACK_PLANS: PlanInfo[] = [
  {
    code: 'starter',
    name: 'Starter',
    tagline: 'For independent contractors starting with 1–2 active sites',
    monthlyPriceInr: 499,
    annualPriceInr: 4990,
    maxProjects: 2,
    maxUsers: 3,
    trialDays: 14,
    features: [
      'Up to 2 active projects',
      'Up to 3 team members',
      'Daily site progress reports',
      'Expense tracking & categories',
    ],
    isActive: true,
  },
  {
    code: 'professional',
    name: 'Professional',
    tagline: 'For growing civil & interior contracting firms',
    monthlyPriceInr: 1499,
    annualPriceInr: 14990,
    maxProjects: 10,
    maxUsers: 10,
    trialDays: 14,
    features: [
      'Up to 10 active projects',
      'Up to 10 team members',
      'Labour attendance, overtime & advances',
      'Material inventory & low-stock alerts',
      'GST invoicing, PDF export & partial payments',
    ],
    isActive: true,
  },
  {
    code: 'business',
    name: 'Business',
    tagline: 'For multi-site firms needing full control and analytics',
    monthlyPriceInr: 2999,
    annualPriceInr: 29990,
    maxProjects: 999,
    maxUsers: 25,
    trialDays: 14,
    features: [
      'Unlimited projects (fair use up to 999)',
      'Up to 25 team members',
      'Profitability, PDF & Excel exports',
      'Full audit trail & priority alerts',
    ],
    isActive: true,
  },
];

export function LandingPage({ onSignIn, signingIn, authError }: LandingPageProps) {
  const [plans, setPlans] = useState<PlanInfo[]>(FALLBACK_PLANS);
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    fetch('/api/plans')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.plans?.length) setPlans(data.plans);
      })
      .catch(() => {
        // Fallback plans already loaded
      });
  }, []);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ContractorOS
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#workflow" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#pricing" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <a href="#faqs" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              FAQs
            </a>
          </nav>

          <button
            onClick={() => onSignIn()}
            disabled={signingIn}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {signingIn ? 'Signing in...' : 'Sign in'}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-blue-800 mb-4 tracking-wide">
                Built for Indian civil, commercial, and interior contractors
              </p>
              <h1 className="font-display text-[clamp(2.25rem,4vw,3.6rem)] font-bold tracking-tight leading-[1.08] text-slate-900 text-balance">
                Run every construction site from one reliable ledger.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                Replace scattered notebooks and Excel sheets with live project budgets, daily site
                reports, labour wage tracking, material stock alerts, GST invoicing, and Razorpay
                team billing.
              </p>

              {authError && (
                <div className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
                  {authError}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  onClick={() => onSignIn('professional')}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  Start 14-day free trial
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#pricing"
                  className="px-4 py-3 text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  View plans from ₹499/mo
                </a>
              </div>

              <div className="mt-6 flex items-center gap-2 text-xs text-slate-500">
                <span>Role-based access</span>
                <span aria-hidden="true">·</span>
                <span>GST-ready PDF invoices</span>
                <span aria-hidden="true">·</span>
                <span>Mobile-ready for sites</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                <img
                  src={HERO_IMG}
                  alt="Engineers inspecting a multi-storey commercial concrete construction site in India"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-width 4-column summary strip below hero */}
          <div className="mt-14 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">4 Roles</p>
              <p className="mt-1 text-sm text-slate-600">Owner, Project Manager, Site Supervisor, Accountant</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">7 Units</p>
              <p className="mt-1 text-sm text-slate-600">Bags, kg, tonnes, cu.ft, cu.m, pieces, and litres</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">0–28% GST</p>
              <p className="mt-1 text-sm text-slate-600">Automatic tax, discount, and partial payment tracking</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">₹499–₹2,999</p>
              <p className="mt-1 text-sm text-slate-600">Transparent monthly plans backed by Razorpay</p>
            </div>
          </div>
        </section>

        {/* Core Capabilities Asymmetric Bento */}
        <section id="features" className="bg-slate-50 border-y border-slate-200 py-16 lg:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-blue-800 mb-2">Platform Capabilities</p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Every workflow between site supervision and client settlement.
              </h2>
            </div>

            <div className="mt-12 grid lg:grid-cols-12 gap-6">
              <article className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <div className="aspect-[16/9] bg-slate-100 overflow-hidden">
                  <img
                    src={SUPERVISION_IMG}
                    alt="Site supervisor reviewing daily construction progress on a tablet"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6 sm:p-8 flex-1">
                  <h3 className="font-display text-xl font-semibold text-slate-900">
                    01. Daily Site Progress &amp; Labour Wages
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Supervisors record work completed, workers present, machinery used, and site
                    issues in under two minutes. Marking attendance (Present, Half Day, Overtime)
                    calculates daily wages and advances automatically.
                  </p>
                </div>
              </article>

              <article className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <img
                    src={MATERIALS_IMG}
                    alt="Organized cement, steel rebar, and aggregate material yard"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6 sm:p-8 flex-1">
                  <h3 className="font-display text-xl font-semibold text-slate-900">
                    02. Materials &amp; Stock Alerts
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Track cement, steel, sand, bricks, and electrical supplies across sites. Available
                    stock updates live on every purchase and consumption entry with instant low-stock
                    alerts.
                  </p>
                </div>
              </article>

              <article className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  03. Project Budgets vs Actuals
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Monitor contract amount, approved budget, expenses, and completion percentage in
                  each project’s dedicated workspace with tasks, documents, and site photos.
                </p>
              </article>

              <article className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  04. GST Invoicing &amp; Partial Payments
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Generate numbered PDF invoices with CGST/SGST totals, track overdue bills, and
                  record UPI, cash, cheque, or bank transfer instalments per client.
                </p>
              </article>

              <article className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  05. PDF &amp; Excel Reporting
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Download clean profitability, expenditure, labour cost, material consumption, and
                  supplier balance reports in one click for accountants and partners.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Workflow & Proof */}
        <section id="workflow" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24">
          <div className="grid lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6">
              <p className="text-xs font-medium text-blue-800 mb-2">How Teams Run On It</p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Isolated workspaces for every business, controlled by role.
              </h2>
              <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
                <div className="py-4">
                  <p className="text-sm font-semibold text-slate-900">Owner / Admin</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Full financial visibility, team invitations, Razorpay plan management, and approvals.
                  </p>
                </div>
                <div className="py-4">
                  <p className="text-sm font-semibold text-slate-900">Project Manager</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Creates projects, tasks, milestones, budgets, and reviews site progress reports.
                  </p>
                </div>
                <div className="py-4">
                  <p className="text-sm font-semibold text-slate-900">Site Supervisor</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Marks daily attendance, logs material consumption, expenses, and site progress photos.
                  </p>
                </div>
                <div className="py-4">
                  <p className="text-sm font-semibold text-slate-900">Accountant</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Manages GST invoices, client receipts, supplier payouts, and exports monthly reports.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-xl p-8">
              <div className="flex items-center gap-4">
                <img
                  src={AVATAR_IMG}
                  alt="Rajesh Kulkarni, Managing Partner at Kulkarni Civil Works"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover border border-slate-200"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">Rajesh Kulkarni</p>
                  <p className="text-xs text-slate-500">
                    Managing Partner · Kulkarni Civil Works, Pune
                  </p>
                </div>
              </div>
              <blockquote className="mt-6 text-base text-slate-800 leading-relaxed">
                “Earlier we reconciled cement slips and mason advances on Sunday nights across six
                WhatsApp groups. With ContractorOS, every site supervisor enters attendance and
                expenses directly, and our accountant raises GST bills with exact margins.”
              </blockquote>
              <div className="mt-6 pt-5 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-600">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Multi-tenant PostgreSQL isolation · Server-verified permissions</span>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="bg-slate-50 border-y border-slate-200 py-16 lg:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
              <div>
                <p className="text-xs font-medium text-blue-800 mb-2">Subscription Plans</p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                  Simple pricing that grows with your sites.
                </h2>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setCycle('monthly')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    cycle === 'monthly' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setCycle('annual')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    cycle === 'annual' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Annual (2 months free)
                </button>
              </div>
            </div>

            <div className="mt-10 grid md:grid-cols-3 gap-6">
              {plans.map((plan) => {
                const isPopular = plan.code === 'professional';
                const price =
                  cycle === 'annual' ? Number(plan.annualPriceInr) : Number(plan.monthlyPriceInr);
                return (
                  <div
                    key={plan.code}
                    className={`bg-white rounded-xl p-6 sm:p-8 flex flex-col border ${
                      isPopular ? 'border-blue-900 ring-1 ring-blue-900/10' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-display text-xl font-semibold text-slate-900">
                        {plan.name}
                      </h3>
                      {isPopular && (
                        <span className="text-xs font-medium text-blue-800">Most chosen</span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm text-slate-600 min-h-[40px]">{plan.tagline}</p>

                    <div className="mt-6 pb-6 border-b border-slate-200">
                      <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900">
                        {formatInr(price)}
                      </span>
                      <span className="text-sm text-slate-500 ml-1">
                        / {cycle === 'annual' ? 'year' : 'month'}
                      </span>
                      <p className="mt-2 text-xs text-slate-500">
                        {plan.maxProjects >= 999 ? 'Unlimited projects' : `Up to ${plan.maxProjects} projects`}
                        {' · '}
                        Up to {plan.maxUsers} users
                      </p>
                    </div>

                    <ul className="mt-6 space-y-3 flex-1">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5 text-sm text-slate-700">
                          <Check className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>

                    <button
                      onClick={() => onSignIn(plan.code)}
                      disabled={signingIn}
                      className={`mt-8 w-full py-2.5 px-4 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isPopular
                          ? 'bg-blue-900 text-white hover:bg-blue-800'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      Start {plan.trialDays}-day free trial
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FAQs */}
        <section id="faqs" className="max-w-3xl mx-auto px-4 sm:px-6 py-16 lg:py-24">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Frequently asked questions
          </h2>
          <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-medium text-slate-900">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && <p className="pb-5 text-sm text-slate-600 leading-relaxed">{item.a}</p>}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span className="font-display font-semibold text-slate-900 text-sm">ContractorOS</span>
          <div className="flex items-center gap-6">
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#pricing" className="hover:text-slate-900">Pricing</a>
            <a href="#faqs" className="hover:text-slate-900">FAQs</a>
          </div>
          <span>Construction Management Software · India</span>
        </div>
      </footer>
    </div>
  );
}
