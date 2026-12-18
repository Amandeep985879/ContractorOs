import { and, eq, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  inventoryTransactions,
  invoices,
  materials,
  notifications,
  payments,
  projects,
} from '../db/schema.ts';

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function sanitizeUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function toMoney(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.00';
  return (Math.round((num + Number.EPSILON) * 100) / 100).toFixed(2);
}

export function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function logAudit(
  orgId: string | null,
  userId: string | null,
  action: string,
  entityType: string,
  entityId?: string | null,
  metadata: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      orgId,
      userId,
      action,
      entityType,
      entityId: entityId ?? null,
      metadata,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function createNotification(
  orgId: string,
  type: string,
  title: string,
  message: string,
  severity: 'info' | 'warning' | 'urgent' = 'info',
) {
  try {
    await db.insert(notifications).values({
      orgId,
      type,
      title,
      message,
      severity,
      channelReady: { whatsapp: false, sms: false },
    });
  } catch (error) {
    console.error('Notification insert failed:', error);
  }
}

export async function recalculateInvoiceStatus(orgId: string, invoiceId: string) {
  const [inv] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.orgId, orgId)))
    .limit(1);
  if (!inv) return null;

  const [paidRow] = await db
    .select({ totalPaid: sql<string>`COALESCE(SUM(${payments.amount}), 0)` })
    .from(payments)
    .where(and(eq(payments.orgId, orgId), eq(payments.invoiceId, invoiceId)));

  const totalPaid = num(paidRow?.totalPaid);
  const totalAmount = num(inv.totalAmount);
  const isOverdue = inv.dueDate < todayIso() && totalPaid < totalAmount;

  let status = inv.status;
  if (totalAmount > 0 && totalPaid >= totalAmount - 0.01) {
    status = 'Paid';
  } else if (totalPaid > 0) {
    status = isOverdue ? 'Overdue' : 'Partially Paid';
  } else if (inv.status !== 'Draft') {
    status = isOverdue ? 'Overdue' : 'Sent';
  }

  const [updated] = await db
    .update(invoices)
    .set({ status })
    .where(and(eq(invoices.id, invoiceId), eq(invoices.orgId, orgId)))
    .returning();
  return updated;
}

export async function computeMaterialBalances(orgId: string) {
  const mats = await db.select().from(materials).where(eq(materials.orgId, orgId));
  const txs = await db
    .select()
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.orgId, orgId));

  const map = new Map<
    string,
    { purchased: number; consumed: number; adjusted: number; totalSpend: number }
  >();
  for (const tx of txs) {
    const entry = map.get(tx.materialId) ?? {
      purchased: 0,
      consumed: 0,
      adjusted: 0,
      totalSpend: 0,
    };
    const qty = num(tx.quantity);
    if (tx.txType === 'purchase') {
      entry.purchased += qty;
      entry.totalSpend += num(tx.totalAmount);
    } else if (tx.txType === 'consumption') {
      entry.consumed += qty;
    } else {
      entry.adjusted += qty;
    }
    map.set(tx.materialId, entry);
  }

  return mats.map((m) => {
    const agg = map.get(m.id) ?? { purchased: 0, consumed: 0, adjusted: 0, totalSpend: 0 };
    const opening = num(m.openingStock);
    const available = Math.round((opening + agg.purchased - agg.consumed + agg.adjusted) * 100) / 100;
    const reorder = num(m.reorderLevel);
    return {
      ...m,
      openingStockNum: opening,
      purchasedQty: agg.purchased,
      consumedQty: agg.consumed,
      adjustedQty: agg.adjusted,
      availableStock: available,
      isLowStock: available <= reorder,
      totalPurchaseSpend: agg.totalSpend,
    };
  });
}

export async function syncSystemAlerts(orgId: string) {
  const today = todayIso();
  // Check overdue invoices dynamically
  const overdueInvs = await db
    .select({ id: invoices.id, status: invoices.status, dueDate: invoices.dueDate })
    .from(invoices)
    .where(and(eq(invoices.orgId, orgId), lt(invoices.dueDate, today)));

  for (const inv of overdueInvs) {
    if (inv.status !== 'Paid' && inv.status !== 'Overdue' && inv.status !== 'Draft') {
      await db
        .update(invoices)
        .set({ status: 'Overdue' })
        .where(and(eq(invoices.id, inv.id), eq(invoices.orgId, orgId)));
    }
  }

  // Check projects past expected completion date
  const activeProjs = await db
    .select({
      id: projects.id,
      status: projects.status,
      expectedCompletionDate: projects.expectedCompletionDate,
    })
    .from(projects)
    .where(and(eq(projects.orgId, orgId), lt(projects.expectedCompletionDate, today)));

  for (const p of activeProjs) {
    if (p.status === 'Active') {
      await db
        .update(projects)
        .set({ status: 'Delayed' })
        .where(and(eq(projects.id, p.id), eq(projects.orgId, orgId)));
    }
  }
}

export function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}
