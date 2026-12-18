import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatInr, todayInput } from '../lib/format.ts';
import type { ClientRow, PaymentMethod } from '../types.ts';

interface SupplierRow {
  id: string;
  name: string;
  type: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  category: string | null;
  contractAmount: string;
  totalPurchased: number;
  totalPaid: number;
  outstandingBalance: number;
}

export function ClientsSuppliersView({ mode }: { mode: 'clients' | 'suppliers' }) {
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [paySupplierId, setPaySupplierId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [type, setType] = useState<'supplier' | 'subcontractor'>('supplier');
  const [category, setCategory] = useState('');
  const [contractAmount, setContractAmount] = useState('0');

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Bank Transfer');
  const [payDate, setPayDate] = useState(todayInput());

  const load = useCallback(async () => {
    if (mode === 'clients') {
      const res = await authFetch('/api/clients');
      const json = await res.json();
      if (res.ok) setClients(json.clients || []);
    } else {
      const res = await authFetch('/api/suppliers');
      const json = await res.json();
      if (res.ok) setSuppliers(json.suppliers || []);
    }
  }, [mode]);

  useEffect(() => {
    setShowForm(false);
    setMessage(null);
    load();
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const endpoint = mode === 'clients' ? '/api/clients' : '/api/suppliers';
    const body =
      mode === 'clients'
        ? { name, phone, email, address, gstin }
        : { name, type, phone, email, address, gstin, category, contractAmount: Number(contractAmount || 0) };
    const res = await authFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
    if (res.ok) {
      setShowForm(false);
      setName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setGstin('');
      setCategory('');
      setContractAmount('0');
      setMessage(mode === 'clients' ? 'Client added.' : 'Supplier/subcontractor added.');
      await load();
    }
  }

  async function handleSupplierPay(e: FormEvent) {
    e.preventDefault();
    if (!paySupplierId) return;
    const res = await authFetch('/api/supplier-payments', {
      method: 'POST',
      body: JSON.stringify({
        supplierId: paySupplierId,
        amount: Number(payAmount),
        paymentMethod: payMethod,
        paymentDate: payDate,
      }),
    });
    if (res.ok) {
      setPaySupplierId(null);
      setPayAmount('');
      setMessage('Supplier payment recorded.');
      await load();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {mode === 'clients' ? 'Clients' : 'Suppliers & Subcontractors'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {mode === 'clients'
              ? 'Client GSTINs, project contracts, invoicing history, and outstanding receivables.'
              : 'Vendor and subcontractor contracts, material purchases, payouts, and pending balances.'}
          </p>
        </div>

        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          {showForm ? 'Close' : mode === 'clients' ? 'Add client' : 'Add supplier'}
        </button>
      </div>

      {message && (
        <div className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {message}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 grid sm:grid-cols-3 gap-4">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={mode === 'clients' ? 'Client name *' : 'Supplier / subcontractor name *'}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            value={gstin}
            onChange={(e) => setGstin(e.target.value)}
            placeholder="GSTIN"
            className="px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
          />
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Billing address"
            className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          {mode === 'suppliers' && (
            <>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'supplier' | 'subcontractor')}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="supplier">Material Supplier</option>
                <option value="subcontractor">Subcontractor</option>
              </select>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Trade / Supply (Cement, Electrical)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                value={contractAmount}
                onChange={(e) => setContractAmount(e.target.value)}
                placeholder="Subcontract amount (₹)"
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </>
          )}
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer">
              Save
            </button>
          </div>
        </form>
      )}

      {paySupplierId && (
        <form onSubmit={handleSupplierPay} className="bg-blue-50 border border-blue-200 rounded-xl p-4 grid sm:grid-cols-4 gap-3 items-end">
          <input
            required
            type="number"
            min="1"
            step="0.01"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            placeholder="Payment amount (₹)"
            className="px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
          />
          <select
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          >
            {(['Bank Transfer', 'UPI', 'Cheque', 'Cash'] as PaymentMethod[]).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            required
            type="date"
            value={payDate}
            onChange={(e) => setPayDate(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          />
          <div className="flex gap-2">
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer">
              Record
            </button>
            <button type="button" onClick={() => setPaySupplierId(null)} className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg cursor-pointer">
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === 'clients' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                <th className="py-3 px-4 font-medium">Client</th>
                <th className="py-3 px-4 font-medium">GSTIN</th>
                <th className="py-3 px-4 font-medium text-right">Projects</th>
                <th className="py-3 px-4 font-medium text-right">Contract Total</th>
                <th className="py-3 px-4 font-medium text-right">Paid</th>
                <th className="py-3 px-4 font-medium text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No clients added yet.
                  </td>
                </tr>
              ) : (
                clients.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">{c.phone || c.email || '—'}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{c.gstin || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{c.projectCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(c.contractTotal)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{formatInr(c.paidTotal)}</td>
                    <td className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${c.outstandingBalance > 0 ? 'text-amber-700' : 'text-slate-600'}`}>
                      {formatInr(c.outstandingBalance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                <th className="py-3 px-4 font-medium">Vendor</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium">GSTIN</th>
                <th className="py-3 px-4 font-medium text-right">Billed / Contract</th>
                <th className="py-3 px-4 font-medium text-right">Paid</th>
                <th className="py-3 px-4 font-medium text-right">Balance</th>
                <th className="py-3 px-4 w-24" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No suppliers or subcontractors added yet.
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-500">{s.category || s.phone || '—'}</p>
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-600">{s.type}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{s.gstin || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatInr(s.type === 'subcontractor' ? s.contractAmount : s.totalPurchased)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{formatInr(s.totalPaid)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-amber-700">
                      {formatInr(s.outstandingBalance)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => setPaySupplierId(s.id)}
                        className="text-xs font-medium text-blue-800 hover:underline cursor-pointer"
                      >
                        Record pay
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
