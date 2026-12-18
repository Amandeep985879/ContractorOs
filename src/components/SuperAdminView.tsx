import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, statusTextColor } from '../lib/format.ts';
import type { PlanInfo } from '../types.ts';

interface AdminOverview {
  stats: {
    registeredBusinesses: number;
    totalUsers: number;
    activeSubscriptions: number;
    trialAccounts: number;
    cancelledSubscriptions: number;
    monthlyRecurringRevenue: number;
  };
  businesses: Array<{
    id: string;
    name: string;
    city: string | null;
    createdAt: string;
    userCount: number;
    subscription: { planCode: string; status: string; billingCycle: string } | null;
  }>;
  plans: PlanInfo[];
  payments: Array<{
    id: string;
    planCode: string;
    amountInr: string;
    status: string;
    paymentMode: string;
    createdAt: string;
  }>;
}

export function SuperAdminView() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [editingPlan, setEditingPlan] = useState<PlanInfo | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch('/api/admin/overview');
    const json = await res.json();
    if (res.ok) setData(json);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function savePlan() {
    if (!editingPlan) return;
    setMessage(null);
    const res = await authFetch(`/api/admin/plans/${editingPlan.code}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: editingPlan.name,
        tagline: editingPlan.tagline,
        monthlyPriceInr: Number(editingPlan.monthlyPriceInr),
        annualPriceInr: Number(editingPlan.annualPriceInr),
        maxProjects: Number(editingPlan.maxProjects),
        maxUsers: Number(editingPlan.maxUsers),
        trialDays: Number(editingPlan.trialDays),
        isActive: editingPlan.isActive,
      }),
    });
    if (res.ok) {
      setMessage(`${editingPlan.name} plan updated.`);
      setEditingPlan(null);
      await load();
    }
  }

  if (!data) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Super Admin Console</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Platform-wide businesses, recurring revenue, subscriptions, and plan pricing controls.
        </p>
      </div>

      {message && (
        <div className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {message}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Businesses</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold">{data.stats.registeredBusinesses}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Users</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold">{data.stats.totalUsers}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Active Subs</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-emerald-700">{data.stats.activeSubscriptions}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Trials</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-amber-700">{data.stats.trialAccounts}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Cancelled</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-red-700">{data.stats.cancelledSubscriptions}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">MRR</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-blue-900">
            {formatInr(data.stats.monthlyRecurringRevenue)}
          </p>
        </div>
      </div>

      {/* Plan Management */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900">Plan &amp; Pricing Management</h2>
        <div className="grid md:grid-cols-3 gap-4">
          {data.plans.map((p) => (
            <div key={p.code} className="border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="font-semibold text-slate-900">{p.name}</span>
                <button
                  onClick={() => setEditingPlan({ ...p })}
                  className="text-xs font-medium text-blue-800 hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
              <p className="font-mono text-sm">
                {formatInr(p.monthlyPriceInr)}/mo · {formatInr(p.annualPriceInr)}/yr
              </p>
              <p className="text-xs text-slate-500">
                Max {p.maxProjects} projects · Max {p.maxUsers} users · {p.trialDays}d trial
              </p>
            </div>
          ))}
        </div>

        {editingPlan && (
          <div className="pt-4 border-t border-slate-200 grid sm:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Monthly (₹)</label>
              <input
                type="number"
                value={editingPlan.monthlyPriceInr}
                onChange={(e) => setEditingPlan({ ...editingPlan, monthlyPriceInr: e.target.value })}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Annual (₹)</label>
              <input
                type="number"
                value={editingPlan.annualPriceInr}
                onChange={(e) => setEditingPlan({ ...editingPlan, annualPriceInr: e.target.value })}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Max Projects</label>
              <input
                type="number"
                value={editingPlan.maxProjects}
                onChange={(e) => setEditingPlan({ ...editingPlan, maxProjects: Number(e.target.value) })}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Max Users</label>
              <input
                type="number"
                value={editingPlan.maxUsers}
                onChange={(e) => setEditingPlan({ ...editingPlan, maxUsers: Number(e.target.value) })}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <button onClick={savePlan} className="px-4 py-1.5 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer">
                Save
              </button>
              <button onClick={() => setEditingPlan(null)} className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg cursor-pointer">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Registered Businesses */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <div className="p-5 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">Registered Businesses</h2>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
              <th className="py-2.5 px-4 font-medium">Business</th>
              <th className="py-2.5 px-4 font-medium">Plan</th>
              <th className="py-2.5 px-4 font-medium">Status</th>
              <th className="py-2.5 px-4 font-medium text-right">Users</th>
              <th className="py-2.5 px-4 font-medium text-right">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.businesses.map((b) => (
              <tr key={b.id}>
                <td className="py-2.5 px-4">
                  <p className="font-medium text-slate-900">{b.name}</p>
                  <p className="text-xs text-slate-500">{b.city || '—'}</p>
                </td>
                <td className="py-2.5 px-4 capitalize">{b.subscription?.planCode || '—'}</td>
                <td className={`py-2.5 px-4 text-xs font-medium capitalize ${statusTextColor(b.subscription?.status || '')}`}>
                  {b.subscription?.status || 'none'}
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">{b.userCount}</td>
                <td className="py-2.5 px-4 text-right text-slate-600">{formatDate(b.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
