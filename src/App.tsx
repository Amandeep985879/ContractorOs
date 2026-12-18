import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  CreditCard,
  FileText,
  FolderKanban,
  HardHat,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Shield,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import { roleLabel } from './lib/format.ts';
import type { AppUser, Entitlements, Organization } from './types.ts';
import { LandingPage } from './components/LandingPage.tsx';
import { OnboardingView } from './components/OnboardingView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { DailyReportsView } from './components/DailyReportsView.tsx';
import { LabourView } from './components/LabourView.tsx';
import { MaterialsView } from './components/MaterialsView.tsx';
import { ExpensesView } from './components/ExpensesView.tsx';
import { ClientsSuppliersView } from './components/ClientsSuppliersView.tsx';
import { InvoicesView } from './components/InvoicesView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { BillingTeamView } from './components/BillingTeamView.tsx';
import { SuperAdminView } from './components/SuperAdminView.tsx';

interface SessionState {
  user: AppUser;
  organization: Organization | null;
  entitlements: Entitlements | null;
  pendingInvite: { id: string; orgId: string; orgName: string; role: string } | null;
}

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'daily-reports', label: 'Daily Progress', icon: ClipboardCheck },
  { id: 'labour', label: 'Labour', icon: HardHat },
  { id: 'materials', label: 'Materials', icon: Package },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'suppliers', label: 'Suppliers', icon: Truck },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'billing', label: 'Team & Billing', icon: CreditCard },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [preferredPlan, setPreferredPlan] = useState('professional');

  const [session, setSession] = useState<SessionState | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadSession = useCallback(async () => {
    setLoadingSession(true);
    try {
      const res = await authFetch('/api/me');
      if (res.ok) {
        const data = (await res.json()) as SessionState;
        setSession(data);
      } else {
        setSession(null);
      }
    } catch {
      setSession(null);
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setSignedIn(Boolean(fbUser));
      setAuthReady(true);
      if (fbUser) {
        loadSession();
      } else {
        setSession(null);
      }
    });
    return () => unsub();
  }, [loadSession]);

  async function handleSignIn(plan?: string) {
    if (plan) setPreferredPlan(plan);
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  }

  if (!authReady || (signedIn && loadingSession && !session)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-600">Loading ContractorOS...</p>
      </div>
    );
  }

  if (!signedIn || !session) {
    return <LandingPage onSignIn={handleSignIn} signingIn={signingIn} authError={authError} />;
  }

  if (!session.organization) {
    return (
      <OnboardingView
        userEmail={session.user.email}
        defaultName={session.user.fullName}
        initialPlan={preferredPlan}
        pendingInvite={session.pendingInvite}
        onComplete={loadSession}
      />
    );
  }

  const navList = session.user.isSuperAdmin
    ? [...NAV_ITEMS, { id: 'admin', label: 'Super Admin', icon: Shield }]
    : NAV_ITEMS;

  const activeLabel = navList.find((n) => n.id === activeTab)?.label || 'Dashboard';

  const selectTab = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-16 px-5 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            ContractorOS
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
          {navList.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 text-slate-700" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">{session.organization.name}</p>
              <p className="text-[11px] text-slate-500 truncate">
                {session.entitlements?.plan.name} · {roleLabel(session.user.role)}
              </p>
            </div>
          </div>
          <button
            onClick={() => logOut()}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="font-display font-bold text-slate-900">ContractorOS</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
              {navList.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg cursor-pointer ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                onClick={() => logOut()}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <p className="text-sm text-slate-500 truncate">
              {session.organization.name} <span className="mx-1">/</span>{' '}
              <span className="font-semibold text-slate-900">{activeLabel}</span>
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 shrink-0">
            <span className="hidden sm:inline">
              {session.entitlements?.plan.name}
              {session.entitlements?.effectiveStatus === 'trialing' ? ' trial' : ''}
            </span>
            <button
              onClick={() => selectTab('billing')}
              className="px-3 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer whitespace-nowrap"
            >
              Billing
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && <DashboardView onNavigate={selectTab} />}
          {activeTab === 'projects' && (
            <ProjectsView
              entitlements={session.entitlements}
              onNavigateBilling={() => selectTab('billing')}
              userRole={session.user.role}
            />
          )}
          {activeTab === 'daily-reports' && <DailyReportsView org={session.organization} />}
          {activeTab === 'labour' && <LabourView />}
          {activeTab === 'materials' && <MaterialsView />}
          {activeTab === 'expenses' && <ExpensesView userRole={session.user.role} />}
          {activeTab === 'clients' && <ClientsSuppliersView mode="clients" />}
          {activeTab === 'suppliers' && <ClientsSuppliersView mode="suppliers" />}
          {activeTab === 'invoices' && <InvoicesView org={session.organization} />}
          {activeTab === 'reports' && <ReportsView org={session.organization} />}
          {activeTab === 'billing' && (
            <BillingTeamView
              org={session.organization}
              userRole={session.user.role}
              userEmail={session.user.email}
              onEntitlementsUpdated={loadSession}
            />
          )}
          {activeTab === 'admin' && session.user.isSuperAdmin && <SuperAdminView />}
        </main>

        {/* Compact Mobile Bottom Navigation (stays under 15% mobile height cap) */}
        <nav className="fixed bottom-0 inset-x-0 z-20 lg:hidden h-14 bg-white border-t border-slate-200 grid grid-cols-5">
          {[
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'projects', label: 'Sites', icon: FolderKanban },
            { id: 'daily-reports', label: 'Reports', icon: ClipboardCheck },
            { id: 'labour', label: 'Labour', icon: HardHat },
            { id: 'expenses', label: 'Spend', icon: Receipt },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => selectTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                  active ? 'text-blue-900' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
