import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, count } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  organizations,
  subscriptionPayments,
  subscriptionPlans,
  subscriptions,
  users,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireOrg,
  requireRole,
  requireSuperAdmin,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  activateSubscriptionPayment,
  computeProration,
  ensureDefaultPlans,
  getOrgEntitlements,
  getRazorpayClient,
  isRazorpayLiveConfigured,
  roundMoney,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from '../billing.ts';
import { logAudit, num, toMoney } from '../helpers.ts';

export const billingRouter = Router();

// Public catalog endpoint for landing page & pricing
billingRouter.get('/plans', async (_req: Request, res: Response) => {
  try {
    await ensureDefaultPlans();
    const plans = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(subscriptionPlans.sortOrder);
    res.json({ plans, razorpayConfigured: isRazorpayLiveConfigured() });
  } catch (error) {
    console.error('Failed to fetch plans:', error);
    res.status(500).json({ error: 'Could not load subscription plans.' });
  }
});

// Authenticated billing status for the current organization
billingRouter.get('/billing/current', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    const entitlements = await getOrgEntitlements(orgId);
    const paymentsHistory = await db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.orgId, orgId))
      .orderBy(desc(subscriptionPayments.createdAt))
      .limit(50);

    const plans = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(subscriptionPlans.sortOrder);

    res.json({ ...entitlements, plans, payments: paymentsHistory });
  } catch (error) {
    console.error('Failed to fetch billing status:', error);
    res.status(500).json({ error: 'Failed to load billing details.' });
  }
});

const createOrderSchema = z.object({
  planCode: z.enum(['starter', 'professional', 'business']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
});

// Preview upgrade/downgrade calculation and limit checks before checkout
billingRouter.post('/billing/preview-change', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan or billing cycle.' });
      return;
    }
    const orgId = req.dbUser!.orgId!;
    const ent = await getOrgEntitlements(orgId);
    const [targetPlan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.code, parsed.data.planCode))
      .limit(1);

    if (!targetPlan) {
      res.status(404).json({ error: 'Selected plan not found.' });
      return;
    }

    const warnings: string[] = [];
    if (ent.usage.totalProjects > targetPlan.maxProjects) {
      warnings.push(
        `You currently have ${ent.usage.totalProjects} projects, which exceeds the ${targetPlan.name} limit of ${targetPlan.maxProjects}. Archive or remove projects before downgrading.`,
      );
    }
    if (ent.usage.seatsUsed > targetPlan.maxUsers) {
      warnings.push(
        `You currently use ${ent.usage.seatsUsed} user seat(s), which exceeds the ${targetPlan.name} limit of ${targetPlan.maxUsers}. Deactivate members before downgrading.`,
      );
    }

    const currentPrice = ent.subscription?.billingCycle === 'annual'
      ? num(ent.plan.annualPriceInr)
      : num(ent.plan.monthlyPriceInr);
    const targetPrice = parsed.data.billingCycle === 'annual'
      ? num(targetPlan.annualPriceInr)
      : num(targetPlan.monthlyPriceInr);

    const proration = computeProration(ent.subscription, currentPrice, targetPrice, parsed.data.billingCycle);

    res.json({
      targetPlan,
      billingCycle: parsed.data.billingCycle,
      targetPriceInr: targetPrice,
      creditAppliedInr: proration.creditInr,
      payableInr: proration.payableInr,
      changeType: proration.changeType,
      canSwitch: warnings.length === 0,
      warnings,
    });
  } catch (error) {
    console.error('Failed to preview plan change:', error);
    res.status(500).json({ error: 'Could not calculate plan change.' });
  }
});

// Create Razorpay order (or clearly labeled sandbox checkout order when keys are unset)
billingRouter.post(
  '/billing/create-order',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid plan or billing cycle.' });
        return;
      }

      const orgId = req.dbUser!.orgId!;
      const ent = await getOrgEntitlements(orgId);
      const [targetPlan] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.code, parsed.data.planCode))
        .limit(1);

      if (!targetPlan) {
        res.status(404).json({ error: 'Plan not found.' });
        return;
      }

      // Enforce downgrade limits server-side
      if (ent.usage.totalProjects > targetPlan.maxProjects) {
        res.status(409).json({
          error: `Cannot switch to ${targetPlan.name}: you have ${ent.usage.totalProjects} projects (limit is ${targetPlan.maxProjects}).`,
        });
        return;
      }
      if (ent.usage.seatsUsed > targetPlan.maxUsers) {
        res.status(409).json({
          error: `Cannot switch to ${targetPlan.name}: you have ${ent.usage.seatsUsed} seats in use (limit is ${targetPlan.maxUsers}).`,
        });
        return;
      }

      const currentPrice = ent.subscription?.billingCycle === 'annual'
        ? num(ent.plan.annualPriceInr)
        : num(ent.plan.monthlyPriceInr);
      const targetPrice = parsed.data.billingCycle === 'annual'
        ? num(targetPlan.annualPriceInr)
        : num(targetPlan.monthlyPriceInr);

      const proration = computeProration(
        ent.subscription,
        currentPrice,
        targetPrice,
        parsed.data.billingCycle,
      );

      const amountPaise = Math.max(100, Math.round(proration.payableInr * 100));
      const razorpay = getRazorpayClient();

      if (razorpay) {
        const order = await razorpay.orders.create({
          amount: amountPaise,
          currency: 'INR',
          receipt: `cos_${orgId.slice(0, 8)}_${Date.now()}`,
          notes: {
            orgId,
            planCode: targetPlan.code,
            billingCycle: parsed.data.billingCycle,
            changeType: proration.changeType,
          },
        });

        const [record] = await db
          .insert(subscriptionPayments)
          .values({
            orgId,
            subscriptionId: ent.subscription?.id ?? null,
            planCode: targetPlan.code,
            billingCycle: parsed.data.billingCycle,
            amountInr: toMoney(proration.payableInr),
            creditAppliedInr: toMoney(proration.creditInr),
            currency: 'INR',
            status: 'created',
            paymentMode: 'razorpay',
            razorpayOrderId: order.id,
            notes: `${proration.changeType} to ${targetPlan.name} (${parsed.data.billingCycle})`,
          })
          .returning();

        res.json({
          mode: 'razorpay',
          keyId: process.env['RAZORPAY_KEY_ID'],
          orderId: order.id,
          amountPaise: order.amount,
          currency: order.currency,
          paymentRecordId: record.id,
          proration,
          plan: targetPlan,
        });
        return;
      }

      // Preview / Sandbox order when Razorpay secrets aren't configured yet
      const sandboxOrderId = `order_sbx_${crypto.randomBytes(8).toString('hex')}`;
      const [record] = await db
        .insert(subscriptionPayments)
        .values({
          orgId,
          subscriptionId: ent.subscription?.id ?? null,
          planCode: targetPlan.code,
          billingCycle: parsed.data.billingCycle,
          amountInr: toMoney(proration.payableInr),
          creditAppliedInr: toMoney(proration.creditInr),
          currency: 'INR',
          status: 'created',
          paymentMode: 'sandbox',
          razorpayOrderId: sandboxOrderId,
          notes: `Sandbox ${proration.changeType} to ${targetPlan.name} (${parsed.data.billingCycle})`,
        })
        .returning();

      res.json({
        mode: 'sandbox',
        keyId: null,
        orderId: sandboxOrderId,
        amountPaise,
        currency: 'INR',
        paymentRecordId: record.id,
        proration,
        plan: targetPlan,
      });
    } catch (error) {
      console.error('Failed to create billing order:', error);
      res.status(500).json({ error: 'Could not initiate subscription checkout.' });
    }
  },
);

const verifySchema = z.object({
  razorpay_order_id: z.string().min(4),
  razorpay_payment_id: z.string().min(4),
  razorpay_signature: z.string().min(4),
});

billingRouter.post(
  '/billing/verify-payment',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = verifySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Missing payment verification details.' });
        return;
      }

      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
      const orgId = req.dbUser!.orgId!;

      const [paymentRow] = await db
        .select()
        .from(subscriptionPayments)
        .where(
          and(
            eq(subscriptionPayments.razorpayOrderId, razorpay_order_id),
            eq(subscriptionPayments.orgId, orgId),
          ),
        )
        .limit(1);

      if (!paymentRow) {
        res.status(404).json({ error: 'Order not found for your organization.' });
        return;
      }

      if (!verifyCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
        await db
          .update(subscriptionPayments)
          .set({ status: 'failed' })
          .where(eq(subscriptionPayments.id, paymentRow.id));
        res.status(400).json({ error: 'Invalid payment signature verification.' });
        return;
      }

      await activateSubscriptionPayment({
        paymentRowId: paymentRow.id,
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        razorpaySignature: razorpay_signature,
        actorUserId: req.dbUser!.id,
      });

      const updated = await getOrgEntitlements(orgId);
      res.json({ success: true, ...updated });
    } catch (error) {
      console.error('Payment verification error:', error);
      res.status(500).json({ error: 'Payment verification failed.' });
    }
  },
);

// Sandbox completion route ONLY allowed when live Razorpay keys are NOT configured
billingRouter.post(
  '/billing/sandbox-complete',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    if (isRazorpayLiveConfigured()) {
      res.status(403).json({ error: 'Sandbox completion is disabled while live Razorpay is active.' });
      return;
    }
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId : '';
    if (!orderId.startsWith('order_sbx_')) {
      res.status(400).json({ error: 'Invalid sandbox order ID.' });
      return;
    }
    try {
      const orgId = req.dbUser!.orgId!;
      const [paymentRow] = await db
        .select()
        .from(subscriptionPayments)
        .where(
          and(
            eq(subscriptionPayments.razorpayOrderId, orderId),
            eq(subscriptionPayments.orgId, orgId),
            eq(subscriptionPayments.paymentMode, 'sandbox'),
          ),
        )
        .limit(1);

      if (!paymentRow) {
        res.status(404).json({ error: 'Sandbox order not found.' });
        return;
      }

      await activateSubscriptionPayment({
        paymentRowId: paymentRow.id,
        razorpayOrderId: orderId,
        razorpayPaymentId: `pay_sbx_${crypto.randomBytes(6).toString('hex')}`,
        razorpaySignature: 'sandbox_verified',
        actorUserId: req.dbUser!.id,
      });

      const updated = await getOrgEntitlements(orgId);
      res.json({ success: true, ...updated });
    } catch (error) {
      console.error('Sandbox checkout error:', error);
      res.status(500).json({ error: 'Could not complete sandbox checkout.' });
    }
  },
);

billingRouter.post(
  '/billing/cancel',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.dbUser!.orgId!;
      const immediate = Boolean(req.body?.immediate);
      const [sub] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.orgId, orgId))
        .limit(1);

      if (!sub) {
        res.status(404).json({ error: 'No active subscription found.' });
        return;
      }

      await db
        .update(subscriptions)
        .set({
          cancelAtPeriodEnd: true,
          status: immediate ? 'cancelled' : sub.status,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, sub.id));

      await logAudit(orgId, req.dbUser!.id, 'subscription.cancelled', 'subscription', sub.id, {
        immediate,
      });

      const updated = await getOrgEntitlements(orgId);
      res.json({ success: true, ...updated });
    } catch (error) {
      console.error('Failed to cancel subscription:', error);
      res.status(500).json({ error: 'Could not cancel subscription.' });
    }
  },
);

// Razorpay webhook handler — MUST be mounted with express.raw({ type: 'application/json' })
export async function razorpayWebhookHandler(req: Request, res: Response): Promise<void> {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));

    if (!process.env['RAZORPAY_WEBHOOK_SECRET']?.trim()) {
      res.status(503).json({ error: 'Webhook secret not configured.' });
      return;
    }

    if (typeof signature !== 'string' || !verifyWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      event: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; status?: string; notes?: Record<string, string> } };
        subscription?: { entity?: { id?: string; status?: string; notes?: Record<string, string> } };
      };
    };

    const paymentEntity = event.payload?.payment?.entity;
    if (event.event === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
      await activateSubscriptionPayment({
        razorpayOrderId: paymentEntity.order_id,
        razorpayPaymentId: paymentEntity.id,
        razorpaySignature: signature,
      });
    } else if (event.event === 'payment.failed' && paymentEntity?.order_id) {
      await db
        .update(subscriptionPayments)
        .set({ status: 'failed' })
        .where(eq(subscriptionPayments.razorpayOrderId, paymentEntity.order_id));
    } else if (event.event === 'subscription.cancelled' && event.payload?.subscription?.entity?.id) {
      const rzpSubId = event.payload.subscription.entity.id;
      await db
        .update(subscriptions)
        .set({ status: 'cancelled', cancelAtPeriodEnd: true, updatedAt: new Date() })
        .where(eq(subscriptions.razorpaySubscriptionId, rzpSubId));
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Webhook handling failed:', error);
    res.status(500).json({ error: 'Webhook processing error.' });
  }
}

// =========================================================================
// Super Admin Dashboard APIs
// =========================================================================
billingRouter.get('/admin/overview', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureDefaultPlans();
    const orgs = await db.select().from(organizations).orderBy(desc(organizations.createdAt));
    const allSubs = await db.select().from(subscriptions);
    const allPlans = await db.select().from(subscriptionPlans).orderBy(subscriptionPlans.sortOrder);
    const allPayments = await db
      .select()
      .from(subscriptionPayments)
      .orderBy(desc(subscriptionPayments.createdAt))
      .limit(100);
    const [userTotalRow] = await db.select({ value: count() }).from(users);

    const planMap = new Map(allPlans.map((p) => [p.code, p]));
    let activeCount = 0;
    let trialCount = 0;
    let cancelledCount = 0;
    let mrrInr = 0;

    for (const s of allSubs) {
      const p = planMap.get(s.planCode);
      if (s.status === 'active') {
        activeCount++;
        const monthly = p
          ? s.billingCycle === 'annual'
            ? num(p.annualPriceInr) / 12
            : num(p.monthlyPriceInr)
          : 0;
        mrrInr += monthly;
      } else if (s.status === 'trialing') {
        trialCount++;
      } else if (s.status === 'cancelled') {
        cancelledCount++;
      }
    }

    const userCountsByOrg = await db
      .select({ orgId: users.orgId, cnt: count() })
      .from(users)
      .groupBy(users.orgId);
    const userCountMap = new Map(userCountsByOrg.map((r) => [r.orgId, Number(r.cnt)]));
    const subMap = new Map(allSubs.map((s) => [s.orgId, s]));

    const businesses = orgs.map((org) => {
      const sub = subMap.get(org.id);
      return {
        ...org,
        userCount: userCountMap.get(org.id) ?? 0,
        subscription: sub ?? null,
      };
    });

    res.json({
      stats: {
        registeredBusinesses: orgs.length,
        totalUsers: Number(userTotalRow?.value ?? 0),
        activeSubscriptions: activeCount,
        trialAccounts: trialCount,
        cancelledSubscriptions: cancelledCount,
        monthlyRecurringRevenue: roundMoney(mrrInr),
      },
      businesses,
      plans: allPlans,
      payments: allPayments,
    });
  } catch (error) {
    console.error('Failed to load super admin overview:', error);
    res.status(500).json({ error: 'Could not load admin dashboard.' });
  }
});

const updatePlanSchema = z.object({
  name: z.string().min(2).max(60),
  tagline: z.string().min(2).max(160),
  monthlyPriceInr: z.number().positive(),
  annualPriceInr: z.number().positive(),
  maxProjects: z.number().int().min(1).max(10000),
  maxUsers: z.number().int().min(1).max(1000),
  trialDays: z.number().int().min(0).max(90),
  isActive: z.boolean().default(true),
});

billingRouter.put('/admin/plans/:code', requireAuth, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  const code = req.params['code'];
  if (!code || !['starter', 'professional', 'business'].includes(code)) {
    res.status(400).json({ error: 'Invalid plan code.' });
    return;
  }
  const parsed = updatePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plan pricing or limits.' });
    return;
  }
  try {
    const [updated] = await db
      .update(subscriptionPlans)
      .set({
        name: parsed.data.name,
        tagline: parsed.data.tagline,
        monthlyPriceInr: toMoney(parsed.data.monthlyPriceInr),
        annualPriceInr: toMoney(parsed.data.annualPriceInr),
        maxProjects: parsed.data.maxProjects,
        maxUsers: parsed.data.maxUsers,
        trialDays: parsed.data.trialDays,
        isActive: parsed.data.isActive,
        updatedAt: new Date(),
      })
      .where(eq(subscriptionPlans.code, code))
      .returning();

    await logAudit(null, req.dbUser!.id, 'admin.plan_updated', 'subscription_plan', code, parsed.data);
    res.json({ plan: updated });
  } catch (error) {
    console.error('Failed to update plan:', error);
    res.status(500).json({ error: 'Could not update subscription plan.' });
  }
});

// Safe read-only diagnostic for database table counts (Super Admin only)
billingRouter.get('/admin/audit-logs', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(60);
    res.json({ logs });
  } catch {
    res.json({ logs: [] });
  }
});
