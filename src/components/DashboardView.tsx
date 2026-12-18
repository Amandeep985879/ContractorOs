import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { AlertTriangle, ArrowRight, Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, formatInrCompact } from '../lib/format.ts';

interface DashboardData {
  kpis: {
    totalProjects: number;
    activeProjects: number;
    completedProjects: number;
    delayedProjects: number;
    totalContractValue: number;
    totalApprovedBudget: number;
    totalExpenses: number;
    totalInvoiced: number;
    moneyReceived: number;
    outstandingPayments: number;
    labourWorkingToday: number;
    lowStockCount: number;
    totalLabourCost: number;
  };
  monthlyCashflow: Array<{
    month: string;
    income: number;
    expenditure: number;
    labourCost: number;
  }>;
  expenseByCategory: Array<{ category: string; amount: number }>;
  projectProfitability: Array<{
    id: string;
    name: string;
    contract: number;
    received: number;
    expenses: number;
    profit: number;
    budgetUtilization: number;
  }>;
  lowStockMaterials: Array<{
    id: string;
    name: string;
    unit: string;
    availableStock: number;
    reorderLevel: string;
  }>;
  recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    severity: string;
    createdAt: string;
  }>;
}

const CHART_COLORS = ['#1e3a8a', '#0284c7', '#0f766e', '#d97706', '#64748b', '#dc2626', '#475569'];

export function DashboardView({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    authFetch('/api/dashboard')
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not load dashboard');
        return json;
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-sm text-red-700">
        {error || 'Dashboard data unavailable.'}
      </div>
    );
  }

  const { kpis } = data;
  const hasProjects = kpis.totalProjects > 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Executive Overview</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Live project financials, workforce presence, and material status across your organization.
          </p>
        </div>
        <button
          onClick={() => onNavigate('projects')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          New project
        </button>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Total contract value</p>
          <p className="mt-2 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-slate-900">
            {formatInrCompact(kpis.totalContractValue)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {kpis.totalProjects} total · {kpis.activeProjects} active
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Money received</p>
          <p className="mt-2 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-emerald-700">
            {formatInrCompact(kpis.moneyReceived)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Outstanding: {formatInrCompact(kpis.outstandingPayments)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Total expenses</p>
          <p className="mt-2 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-slate-900">
            {formatInrCompact(kpis.totalExpenses)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Labour cost: {formatInrCompact(kpis.totalLabourCost)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Site pulse today</p>
          <p className="mt-2 font-mono tabular-nums text-xl sm:text-2xl font-semibold text-slate-900">
            {kpis.labourWorkingToday} workers
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            <span className={kpis.delayedProjects > 0 ? 'text-red-700 font-medium' : ''}>
              {kpis.delayedProjects} delayed
            </span>
            {' · '}
            {kpis.completedProjects} done
            {' · '}
            <span className={kpis.lowStockCount > 0 ? 'text-amber-700 font-medium' : ''}>
              {kpis.lowStockCount} low stock
            </span>
          </p>
        </div>
      </div>

      {/* Empty-state quick start if fresh org */}
      {!hasProjects && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Your workspace is ready for your first site
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Add a client and create your first construction project to populate live cashflow,
              budget utilisation, labour cost, and profitability charts.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => onNavigate('clients')}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Add client
            </button>
            <button
              onClick={() => onNavigate('projects')}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              Create first project
            </button>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Monthly Income, Expenditure &amp; Labour Cost
              </h2>
              <p className="text-xs text-slate-500">Last 6 months from recorded database transactions</p>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthlyCashflow}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => formatInrCompact(v)} />
                <Tooltip formatter={(value: unknown) => formatInr(Number(value))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="income" name="Received" fill="#15803d" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenditure" name="Expenses" fill="#1e3a8a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="labourCost" name="Labour Wages" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Expense Breakdown</h2>
          <p className="text-xs text-slate-500 mb-4">Grouped by cost category</p>
          {data.expenseByCategory.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500">
              No expenses recorded yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.expenseByCategory}
                    dataKey="amount"
                    nameKey="category"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={2}
                  >
                    {data.expenseByCategory.map((entry, index) => (
                      <Cell key={entry.category} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value: unknown) => formatInr(Number(value))} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Profitability & Alerts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Project Profitability &amp; Spend
            </h2>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-blue-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              Full report <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {data.projectProfitability.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Create projects to compare receipts against expenses.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                    <th className="py-2 font-medium">Project</th>
                    <th className="py-2 font-medium text-right">Received</th>
                    <th className="py-2 font-medium text-right">Expenses</th>
                    <th className="py-2 font-medium text-right">Net Cash</th>
                    <th className="py-2 font-medium text-right">Budget Used</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.projectProfitability.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-medium text-slate-900">{row.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700">
                        {formatInrCompact(row.received)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatInrCompact(row.expenses)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-medium ${
                          row.profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatInrCompact(row.profit)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                        {row.budgetUtilization}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* Low stock alerts */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Low-Stock Materials
              </h2>
              <button
                onClick={() => onNavigate('materials')}
                className="text-xs font-medium text-blue-800 hover:underline cursor-pointer"
              >
                Manage stock
              </button>
            </div>
            {data.lowStockMaterials.length === 0 ? (
              <p className="text-sm text-slate-500">All tracked materials are above reorder levels.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.lowStockMaterials.map((m) => (
                  <li key={m.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="truncate font-medium text-slate-900">{m.name}</span>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-red-700 whitespace-nowrap">
                      {m.availableStock} {m.unit} left
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Recent notifications */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
              Recent Activity &amp; Alerts
            </h2>
            {data.recentNotifications.length === 0 ? (
              <p className="text-sm text-slate-500">No alerts yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recentNotifications.slice(0, 4).map((n) => (
                  <li key={n.id} className="py-2.5">
                    <p className="text-sm font-medium text-slate-900">{n.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{n.message}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{formatDate(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
