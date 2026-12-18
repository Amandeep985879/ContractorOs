import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, CreditCard, ShieldCheck, UserPlus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, roleLabel, statusTextColor } from '../lib/format.ts';
import type { BillingCycle, Entitlements, Organization, PlanInfo, UserRole } from '../types.ts';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface BillingPayload extends Entitlements {
  plans: PlanInfo[];
  payments: Array<{
    id: string;
    planCode: string;
    billingCycle: string;
    amountInr: string;
    creditAppliedInr: string;
    status: string;
    paymentMode: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    createdAt: string;
  }>;
}

interface TeamPayload {
  members: Array<{
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    isActive: boolean;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    role: UserRole;
    createdAt: string;
  }>;
}

interface PreviewChange {
  targetPlan: PlanInfo;
  billingCycle: BillingCycle;
  targetPriceInr: number;
  creditAppliedInr: number;
  payableInr: number;
  changeType: string;
  canSwitch: boolean;
  warnings: string[];
}

export function BillingTeamView({
  org,
  userRole,
  userEmail,
  onEntitlementsUpdated,
}: {
  org: Organization | null;
  userRole: UserRole;
  userEmail: string;
  onEntitlementsUpdated: () => void;
}) {
  const [billing, setBilling] = useState<BillingPayload | null>(null);
  const [team, setTeam] = useState<TeamPayload | null>(null);
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const [preview, setPreview] = useState<PreviewChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Team invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('site_supervisor');

  // Sandbox confirmation modal state (only used when live Razorpay keys are unset)
  const [sandboxOrder, setSandboxOrder] = useState<{
    orderId: string;
    planName: string;
    amountInr: number;
  } | null>(null);

  const load = useCallback(async () => {
    const [bRes, tRes] = await Promise.all([authFetch('/api/billing/current'), authFetch('/api/team')]);
    const bJson = await bRes.json();
    const tJson = await tRes.json();
    if (bRes.ok) setBilling(bJson);
    if (tRes.ok) setTeam(tJson);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function requestPreview(planCode: string) {
    setFeedback(null);
    const res = await authFetch('/api/billing/preview-change', {
      method: 'POST',
      body: JSON.stringify({ planCode, billingCycle: cycle }),
    });
    const json = await res.json();
    if (!res.ok) {
      setFeedback({ type: 'err', text: json.error || 'Could not calculate plan change.' });
      return;
    }
    setPreview(json);
  }

  async function startCheckout() {
    if (!preview) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/billing/create-order', {
        method: 'POST',
        body: JSON.stringify({
          planCode: preview.targetPlan.code,
          billingCycle: preview.billingCycle,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not initiate checkout');

      if (data.mode === 'sandbox') {
        setSandboxOrder({
          orderId: data.orderId,
          planName: data.plan.name,
          amountInr: data.proration.payableInr,
        });
        setBusy(false);
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay checkout script. Please retry.');
      }

      const rzp = new window.Razorpay({
        key: data.keyId,
        amount: data.amountPaise,
        currency: data.currency,
        name: 'ContractorOS',
        description: `${data.plan.name} Plan (${preview.billingCycle})`,
        order_id: data.orderId,
        prefill: {
          name: org?.name || '',
          email: userEmail,
          contact: org?.phone || '',
        },
        theme: { color: '#1e3a8a' },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          const vRes = await authFetch('/api/billing/verify-payment', {
            method: 'POST',
            body: JSON.stringify(response),
          });
          const vJson = await vRes.json();
          if (!vRes.ok) {
            setFeedback({ type: 'err', text: vJson.error || 'Signature verification failed.' });
          } else {
            setFeedback({ type: 'ok', text: `Subscription upgraded to ${data.plan.name}!` });
            setPreview(null);
            await load();
            onEntitlementsUpdated();
          }
        },
      });
      rzp.open();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Checkout failed' });
    } finally {
      setBusy(false);
    }
  }

  async function completeSandbox() {
    if (!sandboxOrder) return;
    setBusy(true);
    try {
      const res = await authFetch('/api/billing/sandbox-complete', {
        method: 'POST',
        body: JSON.stringify({ orderId: sandboxOrder.orderId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sandbox completion failed');
      setSandboxOrder(null);
      setPreview(null);
      setFeedback({ type: 'ok', text: `Test payment verified — switched to ${sandboxOrder.planName}.` });
      await load();
      onEntitlementsUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed' });
    } finally {
      setBusy(false);
    }
  }

  async function cancelSubscription() {
    setBusy(true);
    setFeedback(null);
    const res = await authFetch('/api/billing/cancel', {
      method: 'POST',
      body: JSON.stringify({ immediate: false }),
    });
    if (res.ok) {
      setFeedback({ type: 'ok', text: 'Auto-renewal cancelled. Access stays active until period end.' });
      await load();
      onEntitlementsUpdated();
    }
    setBusy(false);
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await authFetch('/api/team/invite', {
      method: 'POST',
      body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
    });
    const json = await res.json();
    if (!res.ok) {
      setFeedback({ type: 'err', text: json.error || 'Could not invite member.' });
      return;
    }
    setInviteEmail('');
    setFeedback({ type: 'ok', text: 'Invitation created. Member can sign in with that Google email to join.' });
    await load();
    onEntitlementsUpdated();
  }

  async function revokeInvite(id: string) {
    await authFetch(`/api/team/invitations/${id}`, { method: 'DELETE' });
    await load();
    onEntitlementsUpdated();
  }

  if (!billing) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  const isOwner = userRole === 'owner';

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Team &amp; Razorpay Billing</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Manage your subscription tier, automatic plan upgrades/downgrades, seat limits, and team roles.
        </p>
      </div>

      {feedback && (
        <div
          className={`text-sm rounded-lg px-4 py-3 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Current Subscription Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 grid md:grid-cols-4 gap-6">
        <div>
          <p className="text-xs text-slate-500">Current plan</p>
          <p className="mt-1 font-display text-xl font-bold text-slate-900">{billing.plan.name}</p>
          <p className={`text-xs font-medium mt-0.5 ${statusTextColor(billing.effectiveStatus)}`}>
            {billing.effectiveStatus}
            {billing.subscription?.cancelAtPeriodEnd ? ' (cancels at end)' : ''}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Projects usage</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {billing.usage.totalProjects} / {billing.usage.maxProjects >= 999 ? '∞' : billing.usage.maxProjects}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{billing.usage.activeProjects} active</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">User seats</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {billing.usage.seatsUsed} / {billing.usage.maxUsers}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {billing.usage.activeUsers} active · {billing.usage.pendingInvites} invited
          </p>
        </div>
        <div className="flex flex-col justify-between items-start md:items-end">
          <div className="text-left md:text-right">
            <p className="text-xs text-slate-500">
              {billing.subscription?.status === 'trialing' ? 'Trial ends' : 'Renews / Ends'}
            </p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {formatDate(billing.subscription?.trialEndsAt || billing.subscription?.currentPeriodEnd)}
            </p>
          </div>
          {isOwner && billing.subscription && !billing.subscription.cancelAtPeriodEnd && (
            <button
              onClick={cancelSubscription}
              disabled={busy}
              className="mt-2 text-xs font-medium text-red-700 hover:underline cursor-pointer"
            >
              Cancel renewal
            </button>
          )}
        </div>
      </div>

      {!billing.razorpayConfigured && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 flex items-start gap-2.5">
          <CreditCard className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
          <span>
            Live Razorpay keys (<span className="font-mono">RAZORPAY_KEY_ID</span>,{' '}
            <span className="font-mono">RAZORPAY_KEY_SECRET</span>,{' '}
            <span className="font-mono">RAZORPAY_WEBHOOK_SECRET</span>) are not configured yet.
            Plan switches use a labeled sandbox verification flow so you can test proration, upgrades,
            downgrades, and limit enforcement safely.
          </span>
        </div>
      )}

      {/* Plans Grid */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-slate-900">Change Plan</h2>
          <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
            <button
              onClick={() => {
                setCycle('monthly');
                setPreview(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                cycle === 'monthly' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => {
                setCycle('annual');
                setPreview(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                cycle === 'annual' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Annual (Save 17%)
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-5">
          {billing.plans.map((p) => {
            const isCurrent = billing.plan.code === p.code && billing.subscription?.billingCycle === cycle;
            const price = cycle === 'annual' ? Number(p.annualPriceInr) : Number(p.monthlyPriceInr);
            return (
              <div
                key={p.code}
                className={`bg-white rounded-xl p-6 border flex flex-col ${
                  billing.plan.code === p.code ? 'border-blue-900' : 'border-slate-200'
                }`}
              >
                <div className="flex items-baseline justify-between">
                  <h3 className="font-display text-lg font-semibold text-slate-900">{p.name}</h3>
                  {billing.plan.code === p.code && (
                    <span className="text-xs font-medium text-blue-800">Current</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">{p.tagline}</p>
                <p className="mt-4 font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  {formatInr(price)}
                  <span className="text-xs font-sans font-normal text-slate-500">
                    {' '}
                    / {cycle === 'annual' ? 'yr' : 'mo'}
                  </span>
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  {p.maxProjects >= 999 ? 'Unlimited projects' : `${p.maxProjects} projects`} · {p.maxUsers} users
                </p>
                <ul className="mt-4 space-y-2 text-xs text-slate-700 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-700 mt-0.5 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                {isOwner && (
                  <button
                    onClick={() => requestPreview(p.code)}
                    disabled={isCurrent && billing.effectiveStatus === 'active'}
                    className="mt-5 w-full py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    {isCurrent && billing.effectiveStatus === 'active' ? 'Active Plan' : `Select ${p.name}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Proration & Limit Preview Panel */}
        {preview && (
          <div className="bg-white border border-blue-900 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-slate-900">
                Preview: {preview.changeType.toUpperCase()} to {preview.targetPlan.name} ({preview.billingCycle})
              </h3>
              <button onClick={() => setPreview(null)} className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer">
                Dismiss
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Plan price</p>
                <p className="font-mono tabular-nums font-medium">{formatInr(preview.targetPriceInr)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Prorated credit</p>
                <p className="font-mono tabular-nums text-emerald-700">- {formatInr(preview.creditAppliedInr)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Amount payable now</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900">{formatInr(preview.payableInr)}</p>
              </div>
            </div>
            {preview.warnings.length > 0 ? (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700 space-y-1">
                {preview.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            ) : (
              <button
                onClick={startCheckout}
                disabled={busy}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer disabled:opacity-60"
              >
                {billing.razorpayConfigured ? 'Proceed to Razorpay Checkout' : 'Continue with Sandbox Checkout'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sandbox Verification Modal */}
      {sandboxOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <ShieldCheck className="w-5 h-5 text-blue-900" />
              <h3 className="font-display text-lg font-bold">Sandbox Subscription Checkout</h3>
            </div>
            <p className="text-sm text-slate-600">
              Live Razorpay credentials are not set. Confirm this test payment to verify the backend
              upgrade to <strong>{sandboxOrder.planName}</strong>.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1 font-mono">
              <p>Order ID: {sandboxOrder.orderId}</p>
              <p>Amount: {formatInr(sandboxOrder.amountInr)}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSandboxOrder(null)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
                Cancel
              </button>
              <button onClick={completeSandbox} disabled={busy} className="px-4 py-2 text-sm font-semibold text-white bg-blue-900 rounded-lg cursor-pointer">
                {busy ? 'Activating...' : 'Confirm Test Payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Team Members */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">Team Members</h2>
          <p className="text-xs text-slate-500">
            Seat usage enforced server-side ({billing.usage.seatsUsed} / {billing.usage.maxUsers} seats).
          </p>
        </div>

        {isOwner && (
          <form onSubmit={handleInvite} className="grid sm:grid-cols-4 gap-3">
            <input
              required
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@gmail.com"
              className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="site_supervisor">Site Supervisor</option>
              <option value="project_manager">Project Manager</option>
              <option value="accountant">Accountant</option>
              <option value="owner">Owner / Admin</option>
            </select>
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer">
              <UserPlus className="w-4 h-4" /> Invite
            </button>
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {team?.members.map((m) => (
            <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
              <div>
                <p className="font-medium text-slate-900">{m.fullName}</p>
                <p className="text-xs text-slate-500">{m.email}</p>
              </div>
              <span className="text-xs font-medium text-slate-700">{roleLabel(m.role)}</span>
            </div>
          ))}
          {team?.invitations.map((inv) => (
            <div key={inv.id} className="py-3 flex items-center justify-between gap-3 text-sm bg-slate-50/70 px-2 rounded">
              <div>
                <p className="font-medium text-slate-700">{inv.email}</p>
                <p className="text-xs text-amber-700">Pending invitation · {roleLabel(inv.role)}</p>
              </div>
              {isOwner && (
                <button onClick={() => revokeInvite(inv.id)} className="text-slate-400 hover:text-red-700 cursor-pointer">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Billing Payment History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <div className="p-5 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">Subscription Payment History</h2>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
              <th className="py-2.5 px-4 font-medium">Date</th>
              <th className="py-2.5 px-4 font-medium">Plan</th>
              <th className="py-2.5 px-4 font-medium">Order ID</th>
              <th className="py-2.5 px-4 font-medium">Mode</th>
              <th className="py-2.5 px-4 font-medium">Status</th>
              <th className="py-2.5 px-4 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {billing.payments.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-500">
                  No subscription payments yet.
                </td>
              </tr>
            ) : (
              billing.payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 px-4 whitespace-nowrap">{formatDate(p.createdAt)}</td>
                  <td className="py-2.5 px-4 capitalize">{p.planCode} ({p.billingCycle})</td>
                  <td className="py-2.5 px-4 font-mono text-xs">{p.razorpayOrderId || '—'}</td>
                  <td className="py-2.5 px-4 capitalize text-slate-600">{p.paymentMode}</td>
                  <td className={`py-2.5 px-4 text-xs font-medium capitalize ${statusTextColor(p.status)}`}>{p.status}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatInr(p.amountInr)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
