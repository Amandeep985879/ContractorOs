import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, statusTextColor, todayInput } from '../lib/format.ts';
import type { AttendanceStatus, PaymentMethod, ProjectRow } from '../types.ts';

interface WorkerRow {
  id: string;
  name: string;
  phone: string | null;
  category: string;
  dailyWageRate: string;
  hourlyOvertimeRate: string;
  daysWorked: number;
  totalEarned: number;
  totalPaid: number;
  advances: number;
  pendingBalance: number;
}

export function LabourView() {
  const [workers, setWorkers] = useState<WorkerRow[]>([]);
  const [attendance, setAttendance] = useState<
    Array<{ id: string; workDate: string; status: string; wageEarned: string; overtimeHours: string; projectName: string }>
  >([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [tab, setTab] = useState<'workers' | 'attendance' | 'payments'>('workers');
  const [message, setMessage] = useState<string | null>(null);

  // Worker form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState('Mason');
  const [dailyRate, setDailyRate] = useState('');
  const [otRate, setOtRate] = useState('');

  // Attendance form
  const [attProjectId, setAttProjectId] = useState('');
  const [attLabourerId, setAttLabourerId] = useState('');
  const [attDate, setAttDate] = useState(todayInput());
  const [attStatus, setAttStatus] = useState<AttendanceStatus>('Present');
  const [attOtHours, setAttOtHours] = useState('0');

  // Payment form
  const [payLabourerId, setPayLabourerId] = useState('');
  const [payProjectId, setPayProjectId] = useState('');
  const [payType, setPayType] = useState<'wage' | 'advance'>('wage');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Cash');
  const [payDate, setPayDate] = useState(todayInput());

  const load = useCallback(async () => {
    const [lRes, pRes] = await Promise.all([authFetch('/api/labour'), authFetch('/api/projects')]);
    const lJson = await lRes.json();
    const pJson = await pRes.json();
    if (lRes.ok) {
      const list = lJson.labourers || [];
      setWorkers(list);
      setAttendance(lJson.recentAttendance || []);
      if (list[0]) {
        if (!attLabourerId) setAttLabourerId(list[0].id);
        if (!payLabourerId) setPayLabourerId(list[0].id);
      }
    }
    if (pRes.ok) {
      const plist = pJson.projects || [];
      setProjects(plist);
      if (plist[0] && !attProjectId) setAttProjectId(plist[0].id);
    }
  }, [attLabourerId, payLabourerId, attProjectId]);

  useEffect(() => {
    load();
  }, [load]);

  async function addWorker(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await authFetch('/api/labourers', {
      method: 'POST',
      body: JSON.stringify({
        name,
        phone,
        category,
        dailyWageRate: Number(dailyRate),
        hourlyOvertimeRate: Number(otRate || 0),
      }),
    });
    if (res.ok) {
      setName('');
      setPhone('');
      setDailyRate('');
      setOtRate('');
      setMessage('Worker registered successfully.');
      await load();
    }
  }

  async function markAttendance(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await authFetch('/api/attendance', {
      method: 'POST',
      body: JSON.stringify({
        projectId: attProjectId,
        labourerId: attLabourerId,
        workDate: attDate,
        status: attStatus,
        overtimeHours: Number(attOtHours || 0),
      }),
    });
    if (res.ok) {
      setMessage('Attendance recorded and wage expense updated.');
      await load();
    }
  }

  async function recordPayment(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await authFetch('/api/labour-payments', {
      method: 'POST',
      body: JSON.stringify({
        labourerId: payLabourerId,
        projectId: payProjectId || null,
        paymentType: payType,
        amount: Number(payAmount),
        paymentMethod: payMethod,
        paymentDate: payDate,
      }),
    });
    if (res.ok) {
      setPayAmount('');
      setMessage(`${payType === 'advance' ? 'Advance' : 'Wage'} payment saved.`);
      await load();
    }
  }

  const totalPending = workers.reduce((s, w) => s + Math.max(0, w.pendingBalance), 0);
  const totalEarnedAll = workers.reduce((s, w) => s + w.totalEarned, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Labour Management</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Register workers, track attendance &amp; overtime, manage advances, and settle pending wages.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Registered workers</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold">{workers.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total wages earned</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold">{formatInr(totalEarnedAll)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Pending payouts</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-amber-700">
            {formatInr(totalPending)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Attendance logs</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold">{attendance.length}</p>
        </div>
      </div>

      {message && (
        <div className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {message}
        </div>
      )}

      <div className="flex items-center gap-1 border-b border-slate-200 pb-1">
        {[
          { id: 'workers', label: 'Workers & Balances' },
          { id: 'attendance', label: 'Mark Attendance' },
          { id: 'payments', label: 'Pay Wages / Advance' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as 'workers' | 'attendance' | 'payments')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer ${
              tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'workers' && (
        <div className="space-y-6">
          <form onSubmit={addWorker} className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-6 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Worker Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ramesh Yadav"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {['Mason', 'Helper', 'Carpenter', 'Bar Bender', 'Electrician', 'Plumber', 'Painter', 'Supervisor'].map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ),
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Daily Rate (₹) *</label>
              <input
                required
                type="number"
                min="1"
                value={dailyRate}
                onChange={(e) => setDailyRate(e.target.value)}
                placeholder="700"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OT / hr (₹)</label>
              <input
                type="number"
                min="0"
                value={otRate}
                onChange={(e) => setOtRate(e.target.value)}
                placeholder="100"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="py-3 px-4 font-medium">Worker</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Daily Rate</th>
                  <th className="py-3 px-4 font-medium text-right">Days</th>
                  <th className="py-3 px-4 font-medium text-right">Earned</th>
                  <th className="py-3 px-4 font-medium text-right">Paid / Adv.</th>
                  <th className="py-3 px-4 font-medium text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No workers registered yet.
                    </td>
                  </tr>
                ) : (
                  workers.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">{w.name}</td>
                      <td className="py-3 px-4 text-slate-600">{w.category}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatInr(w.dailyWageRate)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{w.daysWorked}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatInr(w.totalEarned)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatInr(w.totalPaid)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                          w.pendingBalance > 0 ? 'text-amber-700' : 'text-slate-600'
                        }`}
                      >
                        {formatInr(w.pendingBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-6">
          <form onSubmit={markAttendance} className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Project *</label>
              <select
                required
                value={attProjectId}
                onChange={(e) => setAttProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Worker *</label>
              <select
                required
                value={attLabourerId}
                onChange={(e) => setAttLabourerId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.category})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
              <input
                required
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={attStatus}
                onChange={(e) => setAttStatus(e.target.value as AttendanceStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {(['Present', 'Half Day', 'Overtime', 'Absent'] as AttendanceStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OT Hours</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={attOtHours}
                onChange={(e) => setAttOtHours(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={!attProjectId || !attLabourerId}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Record
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Project</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">OT hrs</th>
                  <th className="py-3 px-4 font-medium text-right">Wage Earned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attendance.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4">{formatDate(a.workDate)}</td>
                    <td className="py-2.5 px-4 text-slate-700">{a.projectName}</td>
                    <td className={`py-2.5 px-4 font-medium ${statusTextColor(a.status)}`}>{a.status}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{a.overtimeHours}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatInr(a.wageEarned)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <form onSubmit={recordPayment} className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Worker *</label>
            <select
              required
              value={payLabourerId}
              onChange={(e) => setPayLabourerId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} — Pending {formatInr(w.pendingBalance)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Project (Optional)</label>
            <select
              value={payProjectId}
              onChange={(e) => setPayProjectId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">General</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
            <select
              value={payType}
              onChange={(e) => setPayType(e.target.value as 'wage' | 'advance')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="wage">Wage Payout</option>
              <option value="advance">Advance Payment</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
            <input
              required
              type="number"
              min="1"
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {(['Cash', 'UPI', 'Bank Transfer', 'Cheque'] as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Date *</label>
            <input
              required
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={!payLabourerId}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Record payment
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
