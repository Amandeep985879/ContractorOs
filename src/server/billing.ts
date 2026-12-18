import crypto from 'crypto';
import Razorpay from 'razorpay';
import { and, count, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  orgInvitations,
  projects,
  subscriptionPayments,
  subscriptionPlans,
  subscriptions,
  users,
  type BillingCycle,
} from '../db/schema.ts';

export const DEFAULT_PLANS = [
  {
    code: 'starter',
    name: 'Starter',
    tagline: 'For independent contractors starting with 1–2 active sites',
    monthlyPriceInr: '499.00',
    annualPriceInr: '4990.00',
    maxProjects: 2,
    maxUsers: 3,
    trialDays: 14,
    features: [
      'Up to 2 active projects',
      'Up to 3 team members',
      'Daily site progress reports',
      'Expense tracking & categories',
      'Basic dashboard overview',
    ],
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'professional',
    name: 'Professional',
    tagline: 'For growing civil & interior contracting firms',
    monthlyPriceInr: '1499.00',
    annualPriceInr: '14990.00',
    maxProjects: 10,
    maxUsers: 10,
    trialDays: 14,
    features: [
      'Up to 10 active projects',
      'Up to 10 team members',
      'Labour attendance, overtime & advances',
      'Material inventory & low-stock alerts',
      'GST invoicing, PDF export & partial payments',
      'Client & supplier ledgers',
    ],
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'business',
    name: 'Business',
    tagline: 'For multi-site firms needing full control and analytics',
    monthlyPriceInr: '2999.00',
    annualPriceInr: '29990.00',
    maxProjects: 999,
    maxUsers: 25,
    trialDays: 14,
    features: [
      'Unlimited projects (fair use up to 999)',
      'Up to 25 team members',
      'All Professional features included',
      'Profitability, PDF & Excel exports',
      'Full audit trail & priority alerts',
      'Dedicated onboarding support',
    ],
    isActive: true,
    sortOrder: 3,
  },
];

let plansSeeded = false;

export async function ensureDefaultPlans(): Promise<void> {
  if (plansSeeded) return;
  try {
    for (const plan of DEFAULT_PLANS) {
      await db
        .insert(subscriptionPlans)
        .values(plan)
        .onConflictDoNothing({ target: subscriptionPlans.code });
    }
    plansSeeded = true;
  } catch (error) {
    console.error('Failed to ensure default subscription plans:', error);
    throw new Error('Could not load subscription plans.', { cause: error });
  }
}

export function isRazorpayLiveConfigured(): boolean {
  return Boolean(
    process.env['RAZORPAY_KEY_ID']?.trim() && process.env['RAZORPAY_KEY_SECRET']?.trim(),
  );
}

export function getRazorpayClient(): Razorpay | null {
  const keyId = process.env['RAZORPAY_KEY_ID']?.trim();
  const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim();
  if (!keyId || !keySecret) return null;
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

export function verifyCheckoutSignature(
  orderId: string,
  paymentId: string,
  signature: string,
): boolean {
  const secret = process.env['RAZORPAY_KEY_SECRET']?.trim();
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
  const secret = process.env['RAZORPAY_WEBHOOK_SECRET']?.trim();
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function calculatePeriodEnd(start: Date, cycle: BillingCycle): Date {
  const end = new Date(start.getTime());
  if (cycle === 'annual') {
    end.setFullYear(end.getFullYear() + 1);
  } else {
    end.setMonth(end.getMonth() + 1);
  }
  return end;
}

export async function getOrgEntitlements(orgId: string) {
  await ensureDefaultPlans();

  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.orgId, orgId))
    .limit(1);

  const planCode = sub?.planCode ?? 'starter';
  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.code, planCode))
    .limit(1);

  const [projectCountRow] = await db
    .select({ value: count() })
    .from(projects)
    .where(and(eq(projects.orgId, orgId), ne(projects.status, 'Completed')));

  const [totalProjectRow] = await db
    .select({ value: count() })
    .from(projects)
    .where(eq(projects.orgId, orgId));

  const [userCountRow] = await db
    .select({ value: count() })
    .from(users)
    .where(and(eq(users.orgId, orgId), eq(users.isActive, true)));

  const [pendingInviteRow] = await db
    .select({ value: count() })
    .from(orgInvitations)
    .where(and(eq(orgInvitations.orgId, orgId), eq(orgInvitations.status, 'pending')));

  const now = new Date();
  const isTrialExpired =
    sub?.status === 'trialing' && sub.trialEndsAt ? new Date(sub.trialEndsAt) < now : false;
  const isPeriodExpired = sub ? new Date(sub.currentPeriodEnd) < now : false;
  const effectiveStatus = !sub
    ? 'cancelled'
    : isTrialExpired
      ? 'past_due'
      : sub.status === 'active' && isPeriodExpired
        ? 'past_due'
        : sub.status;

  const activeProjects = Number(projectCountRow?.value ?? 0);
  const totalProjects = Number(totalProjectRow?.value ?? 0);
  const activeUsers = Number(userCountRow?.value ?? 0);
  const pendingInvites = Number(pendingInviteRow?.value ?? 0);

  return {
    subscription: sub ?? null,
    effectiveStatus,
    plan: plan ?? DEFAULT_PLANS[0],
    usage: {
      activeProjects,
      totalProjects,
      maxProjects: plan?.maxProjects ?? 2,
      activeUsers,
      pendingInvites,
      seatsUsed: activeUsers + pendingInvites,
      maxUsers: plan?.maxUsers ?? 3,
    },
    razorpayConfigured: isRazorpayLiveConfigured(),
  };
}

export async function assertProjectLimit(orgId: string): Promise<void> {
  const ent = await getOrgEntitlements(orgId);
  if (ent.effectiveStatus === 'cancelled') {
    const err = new Error('Your subscription is cancelled. Please renew a plan to create new projects.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
  if (ent.effectiveStatus === 'past_due') {
    const err = new Error('Your trial or billing period has expired. Please upgrade or renew to add projects.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
  if (ent.usage.totalProjects >= ent.usage.maxProjects) {
    const err = new Error(
      `Your ${ent.plan.name} plan allows up to ${ent.usage.maxProjects} project(s). Upgrade to add more.`,
    );
    (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
    (err as Error & { statusCode?: number; code?: string }).code = 'PLAN_LIMIT_PROJECTS';
    throw err;
  }
}

export async function assertUserLimit(orgId: string): Promise<void> {
  const ent = await getOrgEntitlements(orgId);
  if (ent.effectiveStatus === 'cancelled' || ent.effectiveStatus === 'past_due') {
    const err = new Error('Active subscription required to invite new team members.');
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
  if (ent.usage.seatsUsed >= ent.usage.maxUsers) {
    const err = new Error(
      `Your ${ent.plan.name} plan allows up to ${ent.usage.maxUsers} user seat(s). Upgrade to invite more.`,
    );
    (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
    (err as Error & { statusCode?: number; code?: string }).code = 'PLAN_LIMIT_USERS';
    throw err;
  }
}

export function computeProration(
  currentSub: typeof subscriptions.$inferSelect | null,
  currentPlanPrice: number,
  targetPlanPrice: number,
  targetCycle: BillingCycle,
): { creditInr: number; payableInr: number; changeType: 'upgrade' | 'downgrade' | 'renewal' | 'new' } {
  if (!currentSub || currentSub.status === 'trialing' || currentSub.status === 'cancelled') {
    return { creditInr: 0, payableInr: roundMoney(targetPlanPrice), changeType: currentSub ? 'renewal' : 'new' };
  }

  const now = Date.now();
  const start = new Date(currentSub.currentPeriodStart).getTime();
  const end = new Date(currentSub.currentPeriodEnd).getTime();
  const totalMs = Math.max(1, end - start);
  const remainingMs = Math.max(0, end - now);
  const remainingRatio = Math.min(1, remainingMs / totalMs);

  const creditInr = roundMoney(currentPlanPrice * remainingRatio);
  const changeType =
    targetPlanPrice > currentPlanPrice
      ? 'upgrade'
      : targetPlanPrice < currentPlanPrice
        ? 'downgrade'
        : targetCycle !== currentSub.billingCycle
          ? 'upgrade'
          : 'renewal';

  if (changeType === 'downgrade') {
    // Downgrades bill cleanly at the next cycle or reduced amount with credit capped
    return { creditInr: Math.min(creditInr, targetPlanPrice), payableInr: roundMoney(Math.max(1, targetPlanPrice - Math.min(creditInr, targetPlanPrice - 1))), changeType };
  }

  const payableInr = roundMoney(Math.max(1, targetPlanPrice - creditInr));
  return { creditInr, payableInr, changeType };
}

export async function activateSubscriptionPayment(params: {
  paymentRowId?: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string | null;
  actorUserId?: string | null;
}) {
  const [paymentRow] = params.paymentRowId
    ? await db
        .select()
        .from(subscriptionPayments)
        .where(eq(subscriptionPayments.id, params.paymentRowId))
        .limit(1)
    : await db
        .select()
        .from(subscriptionPayments)
        .where(eq(subscriptionPayments.razorpayOrderId, params.razorpayOrderId))
        .limit(1);

  if (!paymentRow) {
    throw new Error('Subscription payment record not found.');
  }
  if (paymentRow.status === 'captured') {
    return paymentRow; // Idempotent webhook replay guard
  }

  const now = new Date();
  const periodEnd = calculatePeriodEnd(now, paymentRow.billingCycle);

  await db
    .update(subscriptionPayments)
    .set({
      status: 'captured',
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature ?? paymentRow.razorpaySignature,
    })
    .where(eq(subscriptionPayments.id, paymentRow.id));

  const [existingSub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.orgId, paymentRow.orgId))
    .limit(1);

  if (existingSub) {
    await db
      .update(subscriptions)
      .set({
        planCode: paymentRow.planCode,
        billingCycle: paymentRow.billingCycle,
        status: 'active',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, existingSub.id));
  } else {
    await db.insert(subscriptions).values({
      orgId: paymentRow.orgId,
      planCode: paymentRow.planCode,
      billingCycle: paymentRow.billingCycle,
      status: 'active',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: false,
    });
  }

  await db.insert(auditLogs).values({
    orgId: paymentRow.orgId,
    userId: params.actorUserId ?? null,
    action: 'subscription.activated',
    entityType: 'subscription_payment',
    entityId: paymentRow.id,
    metadata: {
      planCode: paymentRow.planCode,
      billingCycle: paymentRow.billingCycle,
      amountInr: paymentRow.amountInr,
      mode: paymentRow.paymentMode,
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
    },
  });

  const [updated] = await db
    .select()
    .from(subscriptionPayments)
    .where(eq(subscriptionPayments.id, paymentRow.id))
    .limit(1);
  return updated;
}
