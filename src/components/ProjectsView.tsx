import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Plus, Trash2, CheckCircle2, FileText } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, statusTextColor, todayInput } from '../lib/format.ts';
import type { ClientRow, Entitlements, ProjectRow, ProjectStatus } from '../types.ts';

interface WorkspaceData {
  project: ProjectRow;
  metrics: {
    totalExpenses: number;
    totalReceived: number;
    totalLabourWage: number;
    budgetUtilization: number;
  };
  tasks: Array<{
    id: string;
    title: string;
    milestone: string | null;
    dueDate: string | null;
    status: string;
    progressPct: number;
  }>;
  dailyReports: Array<{ id: string; reportDate: string; workCompleted: string; workersPresent: number }>;
  attendance: Array<{ id: string; workDate: string; status: string; wageEarned: string }>;
  materialTransactions: Array<{ id: string; txType: string; quantity: string; txDate: string; totalAmount: string }>;
  expenses: Array<{ id: string; category: string; amount: string; expenseDate: string; vendor: string | null }>;
  invoices: Array<{ id: string; invoiceNumber: string; totalAmount: string; status: string; dueDate: string }>;
  payments: Array<{ id: string; amount: string; paymentDate: string; paymentMethod: string }>;
  documents: Array<{ id: string; title: string; category: string; fileUrl: string; createdAt: string }>;
}

const STATUSES: ProjectStatus[] = ['Planning', 'Active', 'On Hold', 'Delayed', 'Completed'];

export function ProjectsView({
  entitlements,
  onNavigateBilling,
  userRole,
}: {
  entitlements: Entitlements | null;
  onNavigateBilling: () => void;
  userRole: string;
}) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('All');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitError, setLimitError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [wsTab, setWsTab] = useState<string>('overview');

  // Create form state
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [contractAmount, setContractAmount] = useState('');
  const [approvedBudget, setApprovedBudget] = useState('');
  const [startDate, setStartDate] = useState(todayInput());
  const [expectedCompletionDate, setExpectedCompletionDate] = useState(todayInput());
  const [status, setStatus] = useState<ProjectStatus>('Active');
  const [description, setDescription] = useState('');

  // Workspace task & document forms
  const [taskTitle, setTaskTitle] = useState('');
  const [taskMilestone, setTaskMilestone] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('Photo');
  const [docUrl, setDocUrl] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, cRes] = await Promise.all([authFetch('/api/projects'), authFetch('/api/clients')]);
      const pJson = await pRes.json();
      const cJson = await cRes.json();
      if (pRes.ok) setProjects(pJson.projects || []);
      if (cRes.ok) setClients(cJson.clients || []);
    } catch {
      setError('Could not load projects.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async (id: string) => {
    const res = await authFetch(`/api/projects/${id}/workspace`);
    const json = await res.json();
    if (res.ok) setWorkspace(json);
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) loadWorkspace(selectedId);
  }, [selectedId, loadWorkspace]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLimitError(null);
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name,
          clientId: clientId || null,
          siteAddress,
          contractAmount: Number(contractAmount || 0),
          approvedBudget: Number(approvedBudget || 0),
          startDate,
          expectedCompletionDate,
          status,
          completionPct: status === 'Completed' ? 100 : 0,
          description,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.code === 'PLAN_LIMIT_PROJECTS') {
          setLimitError(json.error);
          return;
        }
        throw new Error(json.error || 'Could not create project');
      }
      setShowCreate(false);
      setName('');
      setSiteAddress('');
      setContractAmount('');
      setApprovedBudget('');
      setDescription('');
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    }
  }

  async function updateProjectMeta(id: string, patch: Record<string, unknown>) {
    await authFetch(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await loadWorkspace(id);
    await loadList();
  }

  async function deleteProject(id: string) {
    await authFetch(`/api/projects/${id}`, { method: 'DELETE' });
    setSelectedId(null);
    setWorkspace(null);
    await loadList();
  }

  async function addTask(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !taskTitle.trim()) return;
    await authFetch(`/api/projects/${selectedId}/tasks`, {
      method: 'POST',
      body: JSON.stringify({
        title: taskTitle,
        milestone: taskMilestone || null,
        dueDate: taskDue || null,
      }),
    });
    setTaskTitle('');
    setTaskMilestone('');
    setTaskDue('');
    await loadWorkspace(selectedId);
  }

  async function toggleTask(taskId: string, current: string) {
    const next = current === 'Completed' ? 'Pending' : 'Completed';
    await authFetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next, progressPct: next === 'Completed' ? 100 : 0 }),
    });
    if (selectedId) await loadWorkspace(selectedId);
  }

  async function addDocument(e: FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    const res = await authFetch(`/api/projects/${selectedId}/documents`, {
      method: 'POST',
      body: JSON.stringify({ title: docTitle, category: docCategory, fileUrl: docUrl }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Could not save document link');
      return;
    }
    setDocTitle('');
    setDocUrl('');
    await loadWorkspace(selectedId);
  }

  if (selectedId && workspace) {
    const { project, metrics } = workspace;
    const tabs = [
      { id: 'overview', label: 'Overview' },
      { id: 'tasks', label: `Tasks (${workspace.tasks.length})` },
      { id: 'reports', label: `Daily Progress (${workspace.dailyReports.length})` },
      { id: 'labour', label: `Labour (${workspace.attendance.length})` },
      { id: 'materials', label: `Materials (${workspace.materialTransactions.length})` },
      { id: 'expenses', label: `Expenses (${workspace.expenses.length})` },
      { id: 'invoices', label: `Invoices (${workspace.invoices.length})` },
      { id: 'payments', label: `Payments (${workspace.payments.length})` },
      { id: 'documents', label: `Docs & Photos (${workspace.documents.length})` },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setSelectedId(null);
                setWorkspace(null);
              }}
              className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
              aria-label="Back to projects"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">{project.name}</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {project.siteAddress} · Due {formatDate(project.expectedCompletionDate)} ·{' '}
                <span className={`font-medium ${statusTextColor(project.status)}`}>
                  {project.status}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(userRole === 'owner' || userRole === 'project_manager') && (
              <select
                value={project.status}
                onChange={(e) => updateProjectMeta(project.id, { status: e.target.value })}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
            {userRole === 'owner' && (
              <button
                onClick={() => deleteProject(project.id)}
                className="p-2 text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                title="Delete project"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Workspace Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Contract amount</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {formatInr(project.contractAmount)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Approved budget</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {formatInr(project.approvedBudget)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Budget utilisation</p>
            <p
              className={`mt-1 font-mono tabular-nums text-lg font-semibold ${
                metrics.budgetUtilization > 100 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {metrics.budgetUtilization}% ({formatInr(metrics.totalExpenses)})
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Completion</p>
            <div className="flex items-center gap-3 mt-1">
              <span className="font-mono tabular-nums text-lg font-semibold text-blue-900">
                {project.completionPct}%
              </span>
              {(userRole === 'owner' || userRole === 'project_manager') && (
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={project.completionPct}
                  onChange={(e) =>
                    updateProjectMeta(project.id, { completionPct: Number(e.target.value) })
                  }
                  className="w-full accent-blue-900"
                />
              )}
            </div>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setWsTab(t.id)}
              className={`px-3 py-2 text-xs font-medium rounded-t-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                wsTab === t.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          {wsTab === 'overview' && (
            <div className="grid md:grid-cols-2 gap-6 text-sm">
              <div>
                <h3 className="font-display font-semibold text-slate-900 mb-2">Scope &amp; Details</h3>
                <p className="text-slate-600 leading-relaxed">
                  {project.description || 'No project description recorded.'}
                </p>
                <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                  <p>Start date: {formatDate(project.startDate)}</p>
                  <p>Expected completion: {formatDate(project.expectedCompletionDate)}</p>
                  <p>Site address: {project.siteAddress}</p>
                </div>
              </div>
              <div>
                <h3 className="font-display font-semibold text-slate-900 mb-2">Financial Snapshot</h3>
                <div className="divide-y divide-slate-100">
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Client receipts</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-700">
                      {formatInr(metrics.totalReceived)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Total recorded expenses</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatInr(metrics.totalExpenses)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Labour wages accrued</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatInr(metrics.totalLabourWage)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Net cash position</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        metrics.totalReceived - metrics.totalExpenses >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formatInr(metrics.totalReceived - metrics.totalExpenses)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {wsTab === 'tasks' && (
            <div className="space-y-4">
              <form onSubmit={addTask} className="grid sm:grid-cols-4 gap-2">
                <input
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Task / milestone title"
                  className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  value={taskMilestone}
                  onChange={(e) => setTaskMilestone(e.target.value)}
                  placeholder="Phase (e.g., Slab 2)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)}
                    className="w-full px-2 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer shrink-0"
                  >
                    Add
                  </button>
                </div>
              </form>

              {workspace.tasks.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No tasks added yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {workspace.tasks.map((t) => (
                    <li key={t.id} className="py-3 flex items-center justify-between gap-3">
                      <button
                        onClick={() => toggleTask(t.id, t.status)}
                        className="flex items-center gap-3 text-left cursor-pointer"
                      >
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 ${
                            t.status === 'Completed' ? 'text-emerald-700' : 'text-slate-300'
                          }`}
                        />
                        <div>
                          <p
                            className={`text-sm font-medium ${
                              t.status === 'Completed'
                                ? 'line-through text-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            {t.title}
                          </p>
                          <p className="text-xs text-slate-500">
                            {t.milestone || 'General'} · Due {formatDate(t.dueDate)}
                          </p>
                        </div>
                      </button>
                      <span className={`text-xs font-medium ${statusTextColor(t.status)}`}>
                        {t.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {wsTab === 'reports' && (
            <div className="divide-y divide-slate-100">
              {workspace.dailyReports.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No daily reports yet for this project.</p>
              ) : (
                workspace.dailyReports.map((r) => (
                  <div key={r.id} className="py-3 text-sm">
                    <p className="text-xs text-slate-500">
                      {formatDate(r.reportDate)} · {r.workersPresent} workers present
                    </p>
                    <p className="mt-1 text-slate-900">{r.workCompleted}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {wsTab === 'labour' && (
            <div className="divide-y divide-slate-100 text-sm">
              {workspace.attendance.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No labour attendance logged yet.</p>
              ) : (
                workspace.attendance.map((a) => (
                  <div key={a.id} className="py-2.5 flex justify-between">
                    <span>
                      {formatDate(a.workDate)} ·{' '}
                      <span className={statusTextColor(a.status)}>{a.status}</span>
                    </span>
                    <span className="font-mono tabular-nums">{formatInr(a.wageEarned)}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {wsTab === 'materials' && (
            <div className="divide-y divide-slate-100 text-sm">
              {workspace.materialTransactions.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No material entries linked to this project.</p>
              ) : (
                workspace.materialTransactions.map((m) => (
                  <div key={m.id} className="py-2.5 flex justify-between">
                    <span>
                      {formatDate(m.txDate)} · {m.txType} · Qty {m.quantity}
                    </span>
                    <span className="font-mono tabular-nums">{formatInr(m.totalAmount)}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {wsTab === 'expenses' && (
            <div className="divide-y divide-slate-100 text-sm">
              {workspace.expenses.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No expenses linked to this project.</p>
              ) : (
                workspace.expenses.map((e) => (
                  <div key={e.id} className="py-2.5 flex justify-between">
                    <span>
                      {formatDate(e.expenseDate)} · {e.category} · {e.vendor || '—'}
                    </span>
                    <span className="font-mono tabular-nums font-medium">{formatInr(e.amount)}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {wsTab === 'invoices' && (
            <div className="divide-y divide-slate-100 text-sm">
              {workspace.invoices.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No invoices created for this project.</p>
              ) : (
                workspace.invoices.map((i) => (
                  <div key={i.id} className="py-2.5 flex justify-between">
                    <span>
                      <span className="font-mono font-medium">{i.invoiceNumber}</span> · Due{' '}
                      {formatDate(i.dueDate)} ·{' '}
                      <span className={statusTextColor(i.status)}>{i.status}</span>
                    </span>
                    <span className="font-mono tabular-nums">{formatInr(i.totalAmount)}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {wsTab === 'payments' && (
            <div className="divide-y divide-slate-100 text-sm">
              {workspace.payments.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No client payments received yet.</p>
              ) : (
                workspace.payments.map((p) => (
                  <div key={p.id} className="py-2.5 flex justify-between">
                    <span>
                      {formatDate(p.paymentDate)} · {p.paymentMethod}
                    </span>
                    <span className="font-mono tabular-nums text-emerald-700 font-medium">
                      {formatInr(p.amount)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {wsTab === 'documents' && (
            <div className="space-y-4">
              <form onSubmit={addDocument} className="grid sm:grid-cols-4 gap-2">
                <input
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Document / photo title"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {['Photo', 'Drawing', 'Contract', 'Permit', 'Receipt', 'Report'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={docUrl}
                  onChange={(e) => setDocUrl(e.target.value)}
                  placeholder="https://... file or Drive URL"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer"
                >
                  Attach link
                </button>
              </form>

              {workspace.documents.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No documents or site photos attached yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {workspace.documents.map((d) => (
                    <li key={d.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                      <div className="flex items-center gap-2.5">
                        <FileText className="w-4 h-4 text-slate-500" />
                        <div>
                          <p className="font-medium text-slate-900">{d.title}</p>
                          <p className="text-xs text-slate-500">
                            {d.category} · {formatDate(d.createdAt)}
                          </p>
                        </div>
                      </div>
                      <a
                        href={d.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-blue-800 hover:underline"
                      >
                        Open
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const filtered = filter === 'All' ? projects : projects.filter((p) => p.status === filter);
  const canCreate = userRole === 'owner' || userRole === 'project_manager';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Projects</h1>
          <p className="text-xs text-slate-500 mt-1">
            {entitlements
              ? `${entitlements.usage.totalProjects} / ${
                  entitlements.usage.maxProjects >= 999 ? 'Unlimited' : entitlements.usage.maxProjects
                } projects used on ${entitlements.plan.name} plan`
              : 'Manage active sites, budgets, tasks, and documents.'}
          </p>
        </div>

        {canCreate && (
          <button
            onClick={() => {
              setShowCreate((v) => !v);
              setLimitError(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            {showCreate ? 'Close form' : 'New project'}
          </button>
        )}
      </div>

      {limitError && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-amber-900">{limitError}</p>
          <button
            onClick={onNavigateBilling}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-900 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Upgrade plan
          </button>
        </div>
      )}

      {error && (
        <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">Create New Project</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Project Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Greenfield Residency Wing B"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Internal / No client linked</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Address *</label>
              <input
                required
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
                placeholder="Plot 14, Baner Road, Pune"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contract Amount (₹) *</label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={contractAmount}
                onChange={(e) => setContractAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Approved Budget (₹) *</label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={approvedBudget}
                onChange={(e) => setApprovedBudget(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                <input
                  required
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-2 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Date</label>
                <input
                  required
                  type="date"
                  value={expectedCompletionDate}
                  onChange={(e) => setExpectedCompletionDate(e.target.value)}
                  className="w-full px-2 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Scope / Notes</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 text-sm text-slate-600 border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              Save project
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {['All', ...STATUSES].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              filter === s
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600">No projects found in this view.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setSelectedId(p.id);
                setWsTab('overview');
              }}
              className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-blue-900 transition-colors cursor-pointer flex flex-col"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900">{p.name}</h3>
                <span className={`text-xs font-medium shrink-0 ${statusTextColor(p.status)}`}>
                  {p.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {p.clientName} · {p.siteAddress}
              </p>

              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Contract</span>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {formatInr(p.contractAmount)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Spent / Budget</span>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {p.budgetUtilization}%
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                  <span>Completion</span>
                  <span className="font-mono tabular-nums">{p.completionPct}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-900 rounded-full"
                    style={{ width: `${Math.min(100, Math.max(0, p.completionPct))}%` }}
                  />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
