import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDate, formatInr, todayInput } from '../lib/format.ts';
import type { MaterialUnit, ProjectRow } from '../types.ts';

interface MaterialRow {
  id: string;
  name: string;
  unit: MaterialUnit;
  openingStockNum: number;
  purchasedQty: number;
  consumedQty: number;
  availableStock: number;
  reorderLevel: string;
  defaultUnitPrice: string;
  isLowStock: boolean;
  supplierName: string | null;
}

interface TxRow {
  id: string;
  materialName: string;
  projectName: string | null;
  supplierName: string | null;
  txType: string;
  quantity: string;
  unitPrice: string;
  totalAmount: string;
  txDate: string;
}

const UNITS: MaterialUnit[] = ['bags', 'kg', 'tonnes', 'cu.ft', 'cu.m', 'pieces', 'litres'];

export function MaterialsView() {
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [txs, setTxs] = useState<TxRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [message, setMessage] = useState<string | null>(null);

  // Add material form
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<MaterialUnit>('bags');
  const [openingStock, setOpeningStock] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('20');
  const [defaultPrice, setDefaultPrice] = useState('');
  const [supplierId, setSupplierId] = useState('');

  // Stock transaction form
  const [txMaterialId, setTxMaterialId] = useState('');
  const [txType, setTxType] = useState<'purchase' | 'consumption'>('purchase');
  const [txProjectId, setTxProjectId] = useState('');
  const [txSupplierId, setTxSupplierId] = useState('');
  const [txQty, setTxQty] = useState('');
  const [txPrice, setTxPrice] = useState('');
  const [txDate, setTxDate] = useState(todayInput());

  const load = useCallback(async () => {
    const [mRes, pRes, sRes] = await Promise.all([
      authFetch('/api/materials'),
      authFetch('/api/projects'),
      authFetch('/api/suppliers'),
    ]);
    const mJson = await mRes.json();
    const pJson = await pRes.json();
    const sJson = await sRes.json();
    if (mRes.ok) {
      const list = mJson.materials || [];
      setMaterials(list);
      setTxs(mJson.transactions || []);
      if (list[0] && !txMaterialId) setTxMaterialId(list[0].id);
    }
    if (pRes.ok) setProjects(pJson.projects || []);
    if (sRes.ok) setSuppliers(sJson.suppliers || []);
  }, [txMaterialId]);

  useEffect(() => {
    load();
  }, [load]);

  async function addMaterial(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await authFetch('/api/materials', {
      method: 'POST',
      body: JSON.stringify({
        name,
        unit,
        openingStock: Number(openingStock || 0),
        reorderLevel: Number(reorderLevel || 0),
        defaultUnitPrice: Number(defaultPrice || 0),
        supplierId: supplierId || null,
      }),
    });
    if (res.ok) {
      setName('');
      setOpeningStock('0');
      setDefaultPrice('');
      setMessage('Material added to inventory.');
      await load();
    }
  }

  async function recordTx(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await authFetch('/api/inventory-transactions', {
      method: 'POST',
      body: JSON.stringify({
        materialId: txMaterialId,
        projectId: txProjectId || null,
        supplierId: txSupplierId || null,
        txType,
        quantity: Number(txQty),
        unitPrice: Number(txPrice || 0),
        txDate,
        logExpense: txType === 'purchase',
      }),
    });
    if (res.ok) {
      setTxQty('');
      setTxPrice('');
      setMessage(
        txType === 'purchase'
          ? 'Purchase recorded, stock updated, and expense logged.'
          : 'Material consumption recorded and available stock updated.',
      );
      await load();
    }
  }

  const lowStock = materials.filter((m) => m.isLowStock);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Materials &amp; Inventory</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Track cement, steel, sand, aggregates, bricks, tiles, and electrical stock with low-stock alerts.
        </p>
      </div>

      {lowStock.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-sm text-amber-900">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <span>
            {lowStock.length} material(s) at or below reorder level:{' '}
            {lowStock.map((m) => `${m.name} (${m.availableStock} ${m.unit})`).join(', ')}
          </span>
        </div>
      )}

      {message && (
        <div className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
          {message}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <form onSubmit={addMaterial} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">Add Material Item</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., OPC 53 Cement"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as MaterialUnit)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="0.01"
              value={openingStock}
              onChange={(e) => setOpeningStock(e.target.value)}
              placeholder="Opening stock"
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              placeholder="Reorder alert level"
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={defaultPrice}
              onChange={(e) => setDefaultPrice(e.target.value)}
              placeholder="Unit price (₹)"
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Default supplier (optional)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add material
          </button>
        </form>

        <form onSubmit={recordTx} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Log Stock Purchase or Consumption
          </h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <select
              required
              value={txMaterialId}
              onChange={(e) => setTxMaterialId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {materials.length === 0 && <option value="">Add a material first</option>}
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.availableStock} {m.unit})
                </option>
              ))}
            </select>
            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value as 'purchase' | 'consumption')}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="purchase">Stock In (Purchase)</option>
              <option value="consumption">Stock Out (Site Consumption)</option>
            </select>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={txQty}
              onChange={(e) => setTxQty(e.target.value)}
              placeholder="Quantity"
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={txPrice}
              onChange={(e) => setTxPrice(e.target.value)}
              placeholder={txType === 'purchase' ? 'Rate per unit (₹)' : 'Optional rate'}
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <select
              value={txProjectId}
              onChange={(e) => setTxProjectId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Allocate to project (optional)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              required
              type="date"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            {txType === 'purchase' && (
              <select
                value={txSupplierId}
                onChange={(e) => setTxSupplierId(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Supplier (optional)</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <button
            type="submit"
            disabled={!txMaterialId}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg cursor-pointer disabled:opacity-50"
          >
            Update stock
          </button>
        </form>
      </div>

      {/* Live Stock Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
              <th className="py-3 px-4 font-medium">Material</th>
              <th className="py-3 px-4 font-medium">Unit</th>
              <th className="py-3 px-4 font-medium text-right">Opening</th>
              <th className="py-3 px-4 font-medium text-right">Purchased</th>
              <th className="py-3 px-4 font-medium text-right">Consumed</th>
              <th className="py-3 px-4 font-medium text-right">Available</th>
              <th className="py-3 px-4 font-medium text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {materials.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No materials added yet.
                </td>
              </tr>
            ) : (
              materials.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 font-medium text-slate-900">{m.name}</td>
                  <td className="py-3 px-4 text-slate-600">{m.unit}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{m.openingStockNum}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                    +{m.purchasedQty}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                    -{m.consumedQty}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                    {m.availableStock}
                  </td>
                  <td
                    className={`py-3 px-4 text-right text-xs font-medium ${
                      m.isLowStock ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {m.isLowStock ? 'Low stock' : 'Adequate'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Transaction history */}
      {txs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
            Recent Stock History
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                  <th className="py-2 font-medium">Date</th>
                  <th className="py-2 font-medium">Material</th>
                  <th className="py-2 font-medium">Type</th>
                  <th className="py-2 font-medium">Project</th>
                  <th className="py-2 font-medium text-right">Qty</th>
                  <th className="py-2 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txs.slice(0, 20).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2">{formatDate(t.txDate)}</td>
                    <td className="py-2 font-medium">{t.materialName}</td>
                    <td className="py-2 capitalize text-slate-600">{t.txType}</td>
                    <td className="py-2 text-slate-600">{t.projectName || 'Central Yard'}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{t.quantity}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{formatInr(t.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
