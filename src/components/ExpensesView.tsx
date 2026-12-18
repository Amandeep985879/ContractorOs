import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, todayInput } from '../lib/format.ts';
import { downloadExcel } from '../lib/exports.ts';
import type { PaymentMethod, ProjectRow } from '../types.ts';

interface ExpenseRow {
  id: string;
  projectName: string;
  category: string;
  amount: string;
  expenseDate: string;
  vendor: string | null;
  paymentMethod: PaymentMethod;
  description: string | null;
  receiptUrl: string | null;
}

const CATEGORIES = [
  'Labour',
  'Material',
  'Transportation',
  'Fuel',
  'Machinery',
  'Equipment Rental',
  'Electricity',
  'Miscellaneous',
];

export function ExpensesView({ userRole }: { userRole: string }) {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [catFilter, setCatFilter] = useState('All');
  const [showForm, setShowForm] = useState(false);

  const [projectId, setProjectId] = useState('');
  const [category, setCategory] = useState('Material');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayInput());
  const [vendor, setVendor] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [description, setDescription] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');

  const load = useCallback(async () => {
    const [eRes, pRes] = await Promise.all([authFetch('/api/expenses'), authFetch('/api/projects')]);
    const eJson = await eRes.json();
    const pJson = await pRes.json();
    if (eRes.ok) setExpenses(eJson.expenses || []);
    if (pRes.ok) setProjects(pJson.projects || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        projectId: projectId || null,
        category,
        amount: Number(amount),
        expenseDate,
        vendor: vendor || null,
        paymentMethod,
        description: description || null,
        receiptUrl: receiptUrl || null,
      }),
    });
    if (res.ok) {
      setShowForm(false);
      setAmount('');
      setVendor('');
      setDescription('');
      setReceiptUrl('');
      await load();
    }
  }

  async function handleDelete(id: string) {
    await authFetch(`/api/expenses/${id}`, { method: 'DELETE' });
    await load();
  }

  const filtered = catFilter === 'All' ? expenses : expenses.filter((e) => e.category === catFilter);
  const total = filtered.reduce((s, e) => s + Number(e.amount || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Expenses</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Filtered total:{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatInr(total)}
            </span>{' '}
            · {filtered.length} entries
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() =>
              downloadExcel(
                'Expenses',
                filtered.map((e) => ({
                  Date: e.expenseDate,
                  Project: e.projectName,
                  Category: e.category,
                  Vendor: e.vendor || '',
                  Method: e.paymentMethod,
                  AmountINR: Number(e.amount),
                  Notes: e.description || '',
                })),
                `ContractorOS_Expenses_${todayInput()}.xlsx`,
              )
            }
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Excel
          </button>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Close' : 'Record expense'}
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
            <input
              required
              type="number"
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
            <input
              required
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {(['UPI', 'Cash', 'Cheque', 'Bank Transfer'] as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Project</label>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">General Overhead</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vendor</label>
            <input
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Receipt URL</label>
            <input
              value={receiptUrl}
              onChange={(e) => setReceiptUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer"
            >
              Save expense
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {['All', ...CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setCatFilter(c)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0 ${
              catFilter === c
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
              <th className="py-3 px-4 font-medium">Date</th>
              <th className="py-3 px-4 font-medium">Project</th>
              <th className="py-3 px-4 font-medium">Category</th>
              <th className="py-3 px-4 font-medium">Vendor</th>
              <th className="py-3 px-4 font-medium">Method</th>
              <th className="py-3 px-4 font-medium text-right">Amount</th>
              {(userRole === 'owner' || userRole === 'accountant') && <th className="py-3 px-4 w-10" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No expenses logged yet.
                </td>
              </tr>
            ) : (
              filtered.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 whitespace-nowrap">{formatDate(e.expenseDate)}</td>
                  <td className="py-3 px-4">{e.projectName}</td>
                  <td className="py-3 px-4 text-slate-700">{e.category}</td>
                  <td className="py-3 px-4 text-slate-600">{e.vendor || '—'}</td>
                  <td className="py-3 px-4 text-slate-600">{e.paymentMethod}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                    {formatInr(e.amount)}
                  </td>
                  {(userRole === 'owner' || userRole === 'accountant') && (
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleDelete(e.id)}
                        className="text-slate-400 hover:text-red-700 cursor-pointer"
                        title="Delete expense"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
