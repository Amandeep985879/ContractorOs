import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, todayInput } from '../lib/format.ts';
import { downloadSiteReportsPdf } from '../lib/exports.ts';
import type { Organization, ProjectRow } from '../types.ts';

interface SiteReport {
  id: string;
  projectId: string;
  projectName: string;
  reportDate: string;
  workCompleted: string;
  workInProgress: string | null;
  workersPresent: number;
  materialsConsumed: string | null;
  machineryUsed: string | null;
  siteProblems: string | null;
  tomorrowPlan: string | null;
  remarks: string | null;
  photoUrls: string[];
}

export function DailyReportsView({ org }: { org: Organization | null }) {
  const [reports, setReports] = useState<SiteReport[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [period, setPeriod] = useState<'all' | 'daily' | 'weekly' | 'monthly'>('all');
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [projectId, setProjectId] = useState('');
  const [reportDate, setReportDate] = useState(todayInput());
  const [workCompleted, setWorkCompleted] = useState('');
  const [workInProgress, setWorkInProgress] = useState('');
  const [workersPresent, setWorkersPresent] = useState('0');
  const [materialsConsumed, setMaterialsConsumed] = useState('');
  const [machineryUsed, setMachineryUsed] = useState('');
  const [siteProblems, setSiteProblems] = useState('');
  const [tomorrowPlan, setTomorrowPlan] = useState('');
  const [remarks, setRemarks] = useState('');
  const [photoUrlsText, setPhotoUrlsText] = useState('');

  const load = useCallback(async () => {
    const [rRes, pRes] = await Promise.all([authFetch('/api/daily-reports'), authFetch('/api/projects')]);
    const rJson = await rRes.json();
    const pJson = await pRes.json();
    if (rRes.ok) setReports(rJson.reports || []);
    if (pRes.ok) {
      const list = pJson.projects || [];
      setProjects(list);
      if (list[0] && !projectId) setProjectId(list[0].id);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const photoUrls = photoUrlsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await authFetch('/api/daily-reports', {
      method: 'POST',
      body: JSON.stringify({
        projectId,
        reportDate,
        workCompleted,
        workInProgress,
        workersPresent: Number(workersPresent || 0),
        materialsConsumed,
        machineryUsed,
        siteProblems,
        tomorrowPlan,
        remarks,
        photoUrls,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Could not submit site report.');
      return;
    }
    setShowForm(false);
    setWorkCompleted('');
    setWorkInProgress('');
    setMaterialsConsumed('');
    setMachineryUsed('');
    setSiteProblems('');
    setTomorrowPlan('');
    setRemarks('');
    setPhotoUrlsText('');
    await load();
  }

  const now = new Date();
  const filtered = reports.filter((r) => {
    if (period === 'all') return true;
    const d = new Date(`${r.reportDate}T00:00:00`);
    const diffDays = (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
    if (period === 'daily') return r.reportDate === todayInput();
    if (period === 'weekly') return diffDays <= 7;
    if (period === 'monthly') return diffDays <= 31;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Daily Site Progress</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Supervisor logs covering progress, labour count, machinery, issues, and next-day plans.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() =>
              downloadSiteReportsPdf(
                `${period.toUpperCase()} Site Progress Report`,
                org?.name || 'ContractorOS',
                filtered,
              )
            }
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Close' : 'Submit report'}
          </button>
        </div>
      </div>

      {error && (
        <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">New Daily Site Report</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Project *</label>
              <select
                required
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {projects.length === 0 && <option value="">Create a project first</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
              <input
                required
                type="date"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Workers Present *</label>
              <input
                required
                type="number"
                min="0"
                value={workersPresent}
                onChange={(e) => setWorkersPresent(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work Completed *</label>
              <textarea
                required
                rows={3}
                value={workCompleted}
                onChange={(e) => setWorkCompleted(e.target.value)}
                placeholder="Completed column shuttering on Floor 2..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work In Progress</label>
              <textarea
                rows={3}
                value={workInProgress}
                onChange={(e) => setWorkInProgress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Materials Consumed</label>
              <input
                value={materialsConsumed}
                onChange={(e) => setMaterialsConsumed(e.target.value)}
                placeholder="45 bags cement, 1.2 tonnes steel"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Machinery Used</label>
              <input
                value={machineryUsed}
                onChange={(e) => setMachineryUsed(e.target.value)}
                placeholder="Concrete mixer, vibrator"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Problems / Blockers</label>
              <input
                value={siteProblems}
                onChange={(e) => setSiteProblems(e.target.value)}
                placeholder="Delay in sand delivery"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tomorrow’s Work Plan</label>
              <input
                value={tomorrowPlan}
                onChange={(e) => setTomorrowPlan(e.target.value)}
                placeholder="Beam casting & curing"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
              <input
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Photograph URLs (comma or line separated)
              </label>
              <input
                value={photoUrlsText}
                onChange={(e) => setPhotoUrlsText(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!projectId}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Save report
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center gap-1">
        {(['all', 'daily', 'weekly', 'monthly'] as const).map((p) => (
          <button
            key={p}
            onClick={() => setPeriod(p)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize cursor-pointer ${
              period === p
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No site progress reports submitted for this period.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((r) => (
            <article key={r.id} className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  {r.projectName}
                </h3>
                <span className="text-xs text-slate-500">
                  {formatDate(r.reportDate)} · {r.workersPresent} workers present
                </span>
              </div>
              <div className="mt-3 grid md:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-500 mb-0.5">Work completed</p>
                  <p className="text-slate-800">{r.workCompleted}</p>
                </div>
                {r.workInProgress && (
                  <div>
                    <p className="text-xs text-slate-500 mb-0.5">In progress</p>
                    <p className="text-slate-800">{r.workInProgress}</p>
                  </div>
                )}
                {r.materialsConsumed && (
                  <div>
                    <p className="text-xs text-slate-500 mb-0.5">Materials consumed</p>
                    <p className="text-slate-700">{r.materialsConsumed}</p>
                  </div>
                )}
                {r.machineryUsed && (
                  <div>
                    <p className="text-xs text-slate-500 mb-0.5">Machinery</p>
                    <p className="text-slate-700">{r.machineryUsed}</p>
                  </div>
                )}
                {r.siteProblems && (
                  <div>
                    <p className="text-xs text-red-700 mb-0.5">Site problems</p>
                    <p className="text-slate-800">{r.siteProblems}</p>
                  </div>
                )}
                {r.tomorrowPlan && (
                  <div>
                    <p className="text-xs text-slate-500 mb-0.5">Tomorrow’s plan</p>
                    <p className="text-slate-700">{r.tomorrowPlan}</p>
                  </div>
                )}
              </div>
              {r.photoUrls?.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-3 text-xs">
                  {r.photoUrls.map((url, idx) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-800 hover:underline"
                    >
                      Site photo {idx + 1}
                    </a>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
