import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { InvoiceRow, Organization } from '../types.ts';
import { formatDate } from './format.ts';

function pdfMoney(value: number | string): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 'INR 0.00';
  return `INR ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function downloadInvoicePdf(invoice: InvoiceRow, org: Organization | null) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const left = 40;
  let y = 48;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  doc.text(org?.name || 'ContractorOS', left, y);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  y += 16;
  if (org?.address) {
    doc.text(org.address, left, y);
    y += 13;
  }
  if (org?.city || org?.state) {
    doc.text([org?.city, org?.state].filter(Boolean).join(', '), left, y);
    y += 13;
  }
  if (org?.gstin) {
    doc.text(`GSTIN: ${org.gstin}`, left, y);
    y += 13;
  }
  if (org?.phone) {
    doc.text(`Phone: ${org.phone}`, left, y);
  }

  // Right-side invoice meta
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(30, 58, 138);
  doc.text('TAX INVOICE', 555, 48, { align: 'right' });

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(`Invoice #: ${invoice.invoiceNumber}`, 555, 68, { align: 'right' });
  doc.text(`Issue Date: ${formatDate(invoice.issueDate)}`, 555, 83, { align: 'right' });
  doc.text(`Due Date: ${formatDate(invoice.dueDate)}`, 555, 98, { align: 'right' });
  doc.text(`Status: ${invoice.status}`, 555, 113, { align: 'right' });

  // Bill To block
  y = Math.max(y + 32, 145);
  doc.setDrawColor(226, 232, 240);
  doc.line(left, y, 555, y);
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO', left, y);
  doc.text('PROJECT', 340, y);
  y += 15;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(invoice.clientName, left, y);
  doc.text(invoice.projectName, 340, y);
  y += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  if (invoice.clientAddress) {
    doc.text(invoice.clientAddress, left, y);
    y += 13;
  }
  if (invoice.clientGstin) {
    doc.text(`GSTIN: ${invoice.clientGstin}`, left, y);
    y += 13;
  }
  if (invoice.clientPhone) {
    doc.text(`Phone: ${invoice.clientPhone}`, left, y);
    y += 13;
  }

  autoTable(doc, {
    startY: Math.max(y + 18, 225),
    head: [['Description', 'Qty', 'Unit', 'Rate', 'Amount']],
    body: invoice.lineItems.map((item) => [
      item.description,
      String(item.quantity),
      item.unit,
      pdfMoney(item.rate),
      pdfMoney(item.amount),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
    columnStyles: {
      1: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
    margin: { left, right: 40 },
  });

  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 360;
  let sy = finalY + 24;
  const rows: Array<[string, string, boolean?]> = [
    ['Subtotal', pdfMoney(invoice.subtotal)],
    ['Discount', `- ${pdfMoney(invoice.discountAmount)}`],
    [`GST (${Number(invoice.gstRate).toFixed(0)}%)`, pdfMoney(invoice.gstAmount)],
    ['Total Invoice Amount', pdfMoney(invoice.totalAmount), true],
    ['Amount Received', pdfMoney(invoice.paidAmount)],
    ['Balance Due', pdfMoney(invoice.balanceDue), true],
  ];

  for (const [label, val, bold] of rows) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10.5 : 9.5);
    doc.setTextColor(bold ? 15 : 71, bold ? 23 : 85, bold ? 42 : 105);
    doc.text(label, 390, sy);
    doc.text(val, 555, sy, { align: 'right' });
    sy += bold ? 19 : 15;
  }

  if (invoice.notes) {
    sy += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Notes / Payment Terms', left, sy);
    sy += 13;
    doc.setFont('helvetica', 'normal');
    doc.text(invoice.notes, left, sy, { maxWidth: 515 });
  }

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text('Generated with ContractorOS — Construction Management SaaS', left, 800);

  doc.save(`${invoice.invoiceNumber}.pdf`);
}

export function downloadSiteReportsPdf(
  title: string,
  orgName: string,
  reports: Array<{
    reportDate: string;
    projectName: string;
    workersPresent: number;
    workCompleted: string;
    workInProgress: string | null;
    siteProblems: string | null;
    tomorrowPlan: string | null;
  }>,
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`${orgName} — ${title}`, 40, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated on ${new Date().toLocaleString('en-IN')} · ${reports.length} report(s)`, 40, 58);

  autoTable(doc, {
    startY: 74,
    head: [['Date', 'Project', 'Workers', 'Work Completed', 'In Progress', 'Issues', 'Tomorrow Plan']],
    body: reports.map((r) => [
      formatDate(r.reportDate),
      r.projectName,
      String(r.workersPresent),
      r.workCompleted,
      r.workInProgress || '—',
      r.siteProblems || 'None',
      r.tomorrowPlan || '—',
    ]),
    headStyles: { fillColor: [30, 58, 138], fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    margin: { left: 40, right: 40 },
  });

  doc.save(`ContractorOS_Site_Reports_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function downloadTablePdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string,
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(title, 40, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, 40, 58);

  autoTable(doc, {
    startY: 74,
    head: [headers],
    body: rows.map((r) => r.map((v) => String(v))),
    headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    margin: { left: 40, right: 40 },
  });

  doc.save(filename);
}

export function downloadExcel(sheetName: string, rows: Record<string, unknown>[], filename: string) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
}
