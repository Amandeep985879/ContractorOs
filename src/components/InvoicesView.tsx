import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { downloadInvoicePdf } from '../lib/exports.ts';
import { formatDate, formatInr, statusTextColor, todayInput } from '../lib/format.ts';
import type { ClientRow, InvoiceRow, Organization, PaymentMethod, ProjectRow } from '../types.ts';

interface DraftLine {
  description: string;
  quantity: string;
  unit: string;
  rate: string;
}

export function InvoicesView({ org }: { org: Organization | null }) {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [payInvoice, setPayInvoice] = useState<InvoiceRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [clientId, setClientId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [issueDate, setIssueDate] = useState(todayInput());
  const [dueDate, setDueDate] = useState(todayInput());
  const [discount, setDiscount] = useState('0');
  const [gstRate, setGstRate] = useState('18');
  const [notes, setNotes] = useState('Payment due within 15 days via NEFT/RTGS or UPI.');
  const [lines, setLines] = useState<DraftLine[]>([
    { description: 'Civil construction stage billing', quantity: '1', unit: 'ls', rate: '' },
  ]);

  // Payment state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Bank Transfer');
  const [payDate, setPayDate] = useState(todayInput());
  const [payRef, setPayRef] = useState('');

  const load = useCallback(async () => {
    const [iRes, cRes, pRes] = await Promise.all([
      authFetch('/api/invoices'),
      authFetch('/api/clients'),
      authFetch('/api/projects'),
    ]);
    const iJson = await iRes.json();
    const cJson = await cRes.json();
    const pJson = await pRes.json();
    if (iRes.ok) setInvoices(iJson.invoices || []);
    if (cRes.ok) {
      const cl = cJson.clients || [];
      setClients(cl);
      if (cl[0] && !clientId) setClientId(cl[0].id);
    }
    if (pRes.ok) setProjects(pJson.projects || []);
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const subtotal = lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.rate || 0), 0);
  const taxable = Math.max(0, subtotal - Number(discount || 0));
  const gstAmount = (taxable * Number(gstRate || 0)) / 100;
  const totalAmount = taxable + gstAmount;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await authFetch('/api/invoices', {
      method: 'POST',
      body: JSON.stringify({
        clientId,
        projectId: projectId || null,
        issueDate,
        dueDate,
        discountAmount: Number(discount || 0),
        gstRate: Number(gstRate || 0),
        notes,
        lineItems: lines.map((l) => ({
          description: l.description,
          quantity: Number(l.quantity || 1),
          unit: l.unit || 'ls',
          rate: Number(l.rate || 0),
        })),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Could not create invoice');
      return;
    }
    setShowCreate(false);
    setLines([{ description: 'Civil construction stage billing', quantity: '1', unit: 'ls', rate: '' }]);
    setDiscount('0');
    await load();
  }

  async function handlePayment(e: FormEvent) {
    e.preventDefault();
    if (!payInvoice) return;
    const res = await authFetch(`/api/invoices/${payInvoice.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amount: Number(payAmount),
        paymentMethod: payMethod,
        paymentDate: payDate,
        reference: payRef || null,
      }),
    });
    if (res.ok) {
      setPayInvoice(null);
      setPayAmount('');
      setPayRef('');
      await load();
    }
  }

  const totalInvoiced = invoices.reduce((s, i) => s + Number(i.totalAmount), 0);
  const totalReceived = invoices.reduce((s, i) => s + i.paidAmount, 0);
  const totalOutstanding = invoices.reduce((s, i) => s + i.balanceDue, 0);
  const overdueCount = invoices.filter((i) => i.status === 'Overdue').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Invoices &amp; Payments</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Create GST invoices, export print-ready PDFs, and track partial client receipts.
          </p>
        </div>
        <button
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          {showCreate ? 'Close' : 'New invoice'}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total invoiced</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold">{formatInr(totalInvoiced)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Amount received</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-emerald-700">{formatInr(totalReceived)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Outstanding balance</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-amber-700">{formatInr(totalOutstanding)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Overdue invoices</p>
          <p className="mt-1 font-mono tabular-nums text-xl font-semibold text-red-700">{overdueCount}</p>
        </div>
      </div>

      {error && (
        <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">Create GST Tax Invoice</h2>
          <div className="grid sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client *</label>
              <select
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {clients.length === 0 && <option value="">Add a client first</option>}
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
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
                <option value="">General</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date *</label>
              <input required type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
              <input required type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">Line Items</p>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  required
                  value={line.description}
                  onChange={(e) =>
                    setLines((prev) => prev.map((it, i) => (i === idx ? { ...it, description: e.target.value } : it)))
                  }
                  placeholder="Work description"
                  className="col-span-5 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={line.quantity}
                  onChange={(e) =>
                    setLines((prev) => prev.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it)))
                  }
                  placeholder="Qty"
                  className="col-span-2 px-2 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <input
                  value={line.unit}
                  onChange={(e) =>
                    setLines((prev) => prev.map((it, i) => (i === idx ? { ...it, unit: e.target.value } : it)))
                  }
                  placeholder="Unit"
                  className="col-span-1 px-2 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.rate}
                  onChange={(e) =>
                    setLines((prev) => prev.map((it, i) => (i === idx ? { ...it, rate: e.target.value } : it)))
                  }
                  placeholder="Rate (₹)"
                  className="col-span-3 px-2 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => lines.length > 1 && setLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 flex justify-center text-slate-400 hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, { description: '', quantity: '1', unit: 'sqft', rate: '' }])}
              className="text-xs font-medium text-blue-800 hover:underline cursor-pointer"
            >
              + Add line item
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Discount (₹)</label>
              <input type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate (%)</label>
              <select value={gstRate} onChange={(e) => setGstRate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg">
                {['0', '5', '12', '18', '28'].map((r) => (
                  <option key={r} value={r}>
                    {r}% GST
                  </option>
                ))}
              </select>
            </div>
            <div className="text-right space-y-1 text-sm">
              <p className="text-slate-600">Subtotal: <span className="font-mono tabular-nums">{formatInr(subtotal)}</span></p>
              <p className="text-slate-600">GST: <span className="font-mono tabular-nums">{formatInr(gstAmount)}</span></p>
              <p className="font-semibold text-slate-900">Total: <span className="font-mono tabular-nums">{formatInr(totalAmount)}</span></p>
            </div>
          </div>

          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Invoice terms / bank note"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={!clientId} className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer disabled:opacity-50">
              Generate invoice
            </button>
          </div>
        </form>
      )}

      {payInvoice && (
        <form onSubmit={handlePayment} className="bg-blue-50 border border-blue-200 rounded-xl p-5 space-y-3">
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-blue-950">
              Record Payment for {payInvoice.invoiceNumber} (Due {formatInr(payInvoice.balanceDue)})
            </p>
            <button type="button" onClick={() => setPayInvoice(null)} className="text-xs text-blue-800 hover:underline cursor-pointer">
              Cancel
            </button>
          </div>
          <div className="grid sm:grid-cols-4 gap-3">
            <input required type="number" min="1" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Amount (₹)" className="px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg" />
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg">
              {(['Bank Transfer', 'UPI', 'Cheque', 'Cash'] as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input required type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
            <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="UTR / Cheque / Ref #" className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg" />
          </div>
          <button type="submit" className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer">
            Save payment
          </button>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
              <th className="py-3 px-4 font-medium">Invoice #</th>
              <th className="py-3 px-4 font-medium">Client / Project</th>
              <th className="py-3 px-4 font-medium">Due Date</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Total</th>
              <th className="py-3 px-4 font-medium text-right">Balance</th>
              <th className="py-3 px-4 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {invoices.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No invoices generated yet.
                </td>
              </tr>
            ) : (
              invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900">{inv.invoiceNumber}</td>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900">{inv.clientName}</p>
                    <p className="text-xs text-slate-500">{inv.projectName}</p>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">{formatDate(inv.dueDate)}</td>
                  <td className={`py-3 px-4 text-xs font-medium ${statusTextColor(inv.status)}`}>{inv.status}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(inv.totalAmount)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">{formatInr(inv.balanceDue)}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                    <button
                      onClick={() => downloadInvoicePdf(inv, org)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF
                    </button>
                    {inv.balanceDue > 0 && (
                      <button
                        onClick={() => {
                          setPayInvoice(inv);
                          setPayAmount(String(inv.balanceDue));
                        }}
                        className="text-xs font-medium text-blue-800 hover:underline cursor-pointer"
                      >
                        Record pay
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
