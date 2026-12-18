import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { downloadExcel, downloadTablePdf } from '../lib/exports.ts';
import { formatInr, todayInput } from '../lib/format.ts';
import type { Organization } from '../types.ts';

interface ReportSummary {
  generatedAt: string;
  projectReport: Array<{
    name: string;
    status: string;
    estimatedContract: number;
    approvedBudget: number;
    actualReceived: number;
    actualExpense: number;
    actualLabourCost: number;
    projectedProfit: number;
    actualProfitToDate: number;
    budgetVariance: number;
  }>;
  expenses: Array<{ expenseDate: string; category: string; amount: string; vendor: string | null; paymentMethod: string }>;
  invoices: Array<{ invoiceNumber: string; issueDate: string; dueDate: string; status: string; totalAmount: string }>;
  materials: Array<{ name: string; unit: string; openingStockNum: number; purchasedQty: number; consumedQty: number; availableStock: number }>;
  suppliers: Array<{ name: string; type: string; gstin: string | null; contractAmount: string }>;
}

export function ReportsView({ org }: { org: Organization | null }) {
  const [data, setData] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch('/api/reports/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => setData(json))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }
  if (!data) {
    return <div className="text-sm text-red-700">Failed to load report summary.</div>;
  }

  const orgName = org?.name || 'ContractorOS';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Reports &amp; Analytics</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Download PDF and Excel exports distinguishing estimated contracts/budgets from actual recorded cashflows.
        </p>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-slate-900">Project Profitability</h2>
            <p className="text-xs text-slate-500 mt-1">Estimated contract vs actual receipts &amp; expenses.</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() =>
                downloadTablePdf(
                  `${orgName} — Project Profitability`,
                  `Estimates vs Actuals · ${todayInput()}`,
                  ['Project', 'Status', 'Est. Contract', 'Budget', 'Actual Recd.', 'Actual Exp.', 'Actual Net'],
                  data.projectReport.map((p) => [
                    p.name,
                    p.status,
                    p.estimatedContract,
                    p.approvedBudget,
                    p.actualReceived,
                    p.actualExpense,
                    p.actualProfitToDate,
                  ]),
                  `Profitability_${todayInput()}.pdf`,
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              onClick={() => downloadExcel('Profitability', data.projectReport, `Profitability_${todayInput()}.xlsx`)}
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-slate-900">Expenditure Ledger</h2>
            <p className="text-xs text-slate-500 mt-1">All recorded labour, material, fuel, and site expenses.</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() =>
                downloadTablePdf(
                  `${orgName} — Expenditure Report`,
                  `Actual Recorded Expenses · ${todayInput()}`,
                  ['Date', 'Category', 'Vendor', 'Method', 'Amount (INR)'],
                  data.expenses.map((e) => [e.expenseDate, e.category, e.vendor || '-', e.paymentMethod, e.amount]),
                  `Expenses_${todayInput()}.pdf`,
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              onClick={() => downloadExcel('Expenses', data.expenses, `Expenses_${todayInput()}.xlsx`)}
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-slate-900">Material Consumption</h2>
            <p className="text-xs text-slate-500 mt-1">Opening, purchased, consumed, and live stock balances.</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() =>
                downloadTablePdf(
                  `${orgName} — Material Inventory`,
                  `Live Stock Balances · ${todayInput()}`,
                  ['Material', 'Unit', 'Opening', 'Purchased', 'Consumed', 'Available'],
                  data.materials.map((m) => [m.name, m.unit, m.openingStockNum, m.purchasedQty, m.consumedQty, m.availableStock]),
                  `Materials_${todayInput()}.pdf`,
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              onClick={() => downloadExcel('Materials', data.materials, `Materials_${todayInput()}.xlsx`)}
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="font-display font-semibold text-slate-900">Invoice Register</h2>
            <p className="text-xs text-slate-500 mt-1">Issued, partially paid, paid, and overdue GST bills.</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() =>
                downloadTablePdf(
                  `${orgName} — Invoice Register`,
                  `Client GST Billing · ${todayInput()}`,
                  ['Invoice #', 'Issue Date', 'Due Date', 'Status', 'Total (INR)'],
                  data.invoices.map((i) => [i.invoiceNumber, i.issueDate, i.dueDate, i.status, i.totalAmount]),
                  `Invoices_${todayInput()}.pdf`,
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              onClick={() => downloadExcel('Invoices', data.invoices, `Invoices_${todayInput()}.xlsx`)}
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
          </div>
        </div>
      </div>

      {/* Estimates vs Actuals Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <div className="p-5 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Estimates vs Actuals by Project
          </h2>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
              <th className="py-3 px-4 font-medium">Project</th>
              <th className="py-3 px-4 font-medium text-right">Est. Contract</th>
              <th className="py-3 px-4 font-medium text-right">Approved Budget</th>
              <th className="py-3 px-4 font-medium text-right">Projected Margin</th>
              <th className="py-3 px-4 font-medium text-right">Actual Received</th>
              <th className="py-3 px-4 font-medium text-right">Actual Expense</th>
              <th className="py-3 px-4 font-medium text-right">Actual Net</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.projectReport.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No project records available yet.
                </td>
              </tr>
            ) : (
              data.projectReport.map((p) => (
                <tr key={p.name}>
                  <td className="py-3 px-4 font-medium text-slate-900">{p.name}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">{formatInr(p.estimatedContract)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">{formatInr(p.approvedBudget)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">{formatInr(p.projectedProfit)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{formatInr(p.actualReceived)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatInr(p.actualExpense)}</td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${p.actualProfitToDate >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {formatInr(p.actualProfitToDate)}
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
