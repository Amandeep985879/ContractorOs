import { Router, type Response } from 'express';
import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  attendance,
  clients,
  dailyReports,
  documents,
  expenses,
  inventoryTransactions,
  invoices,
  labourPayments,
  labourers,
  materials,
  notifications,
  orgInvitations,
  organizations,
  payments,
  projects,
  subscriptionPlans,
  subscriptions,
  supplierPayments,
  suppliers,
  tasks,
  users,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireOrg,
  requireRole,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  assertProjectLimit,
  assertUserLimit,
  calculatePeriodEnd,
  ensureDefaultPlans,
  getOrgEntitlements,
} from '../billing.ts';
import {
  computeMaterialBalances,
  createNotification,
  isUuid,
  logAudit,
  num,
  recalculateInvoiceStatus,
  sanitizeUrl,
  syncSystemAlerts,
  todayIso,
  toMoney,
} from '../helpers.ts';

export const opsRouter = Router();

// =========================================================================
// Auth Session & Organization Onboarding
// =========================================================================
opsRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    let org = null;
    let entitlements = null;
    let pendingInvite = null;

    if (user.orgId) {
      const [orgRow] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, user.orgId))
        .limit(1);
      org = orgRow ?? null;
      if (org) {
        entitlements = await getOrgEntitlements(org.id);
      }
    } else {
      const [inv] = await db
        .select({
          id: orgInvitations.id,
          orgId: orgInvitations.orgId,
          role: orgInvitations.role,
          orgName: organizations.name,
        })
        .from(orgInvitations)
        .innerJoin(organizations, eq(orgInvitations.orgId, organizations.id))
        .where(
          and(
            eq(orgInvitations.email, user.email.toLowerCase()),
            eq(orgInvitations.status, 'pending'),
          ),
        )
        .limit(1);
      pendingInvite = inv ?? null;
    }

    res.json({ user, organization: org, entitlements, pendingInvite });
  } catch (error) {
    console.error('Failed to load profile:', error);
    res.status(500).json({ error: 'Could not load user session.' });
  }
});

const createOrgSchema = z.object({
  name: z.string().min(2).max(120),
  gstin: z.string().max(20).optional().nullable(),
  phone: z.string().max(24).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  address: z.string().max(240).optional().nullable(),
  city: z.string().max(80).optional().nullable(),
  state: z.string().max(80).optional().nullable(),
  invoicePrefix: z.string().min(2).max(10).optional().default('COS'),
  planCode: z.enum(['starter', 'professional', 'business']).optional().default('professional'),
  fullName: z.string().min(2).max(100).optional(),
});

opsRouter.post('/org/setup', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (req.dbUser!.orgId) {
      res.status(409).json({ error: 'You already belong to an organization.' });
      return;
    }
    const parsed = createOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid business name and details.' });
      return;
    }
    await ensureDefaultPlans();
    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.code, parsed.data.planCode))
      .limit(1);

    const [org] = await db
      .insert(organizations)
      .values({
        name: parsed.data.name.trim(),
        gstin: parsed.data.gstin?.trim().toUpperCase() || null,
        phone: parsed.data.phone?.trim() || null,
        email: parsed.data.email?.trim() || req.dbUser!.email,
        address: parsed.data.address?.trim() || null,
        city: parsed.data.city?.trim() || null,
        state: parsed.data.state?.trim() || null,
        invoicePrefix: (parsed.data.invoicePrefix || 'COS').toUpperCase().replace(/[^A-Z0-9]/g, ''),
      })
      .returning();

    const now = new Date();
    const trialDays = plan?.trialDays ?? 14;
    const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
    const periodEnd = calculatePeriodEnd(now, 'monthly');

    await db.insert(subscriptions).values({
      orgId: org.id,
      planCode: parsed.data.planCode,
      status: 'trialing',
      billingCycle: 'monthly',
      trialEndsAt,
      currentPeriodStart: now,
      currentPeriodEnd: trialEndsAt > periodEnd ? trialEndsAt : periodEnd,
    });

    await db
      .update(users)
      .set({
        orgId: org.id,
        role: 'owner',
        fullName: parsed.data.fullName?.trim() || req.dbUser!.fullName,
      })
      .where(eq(users.id, req.dbUser!.id));

    await createNotification(
      org.id,
      'billing',
      `Welcome to ContractorOS (${trialDays}-day free trial)`,
      `Your ${plan?.name ?? 'Professional'} trial is active until ${trialEndsAt.toISOString().slice(0, 10)}.`,
      'info',
    );
    await logAudit(org.id, req.dbUser!.id, 'org.created', 'organization', org.id, {
      planCode: parsed.data.planCode,
    });

    const entitlements = await getOrgEntitlements(org.id);
    const [updatedUser] = await db.select().from(users).where(eq(users.id, req.dbUser!.id)).limit(1);
    res.status(201).json({ organization: org, user: updatedUser, entitlements });
  } catch (error) {
    console.error('Org setup error:', error);
    res.status(500).json({ error: 'Could not create organization.' });
  }
});

opsRouter.post('/org/accept-invite', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const inviteId = typeof req.body?.inviteId === 'string' ? req.body.inviteId : '';
    if (!isUuid(inviteId)) {
      res.status(400).json({ error: 'Invalid invitation ID.' });
      return;
    }
    const [inv] = await db
      .select()
      .from(orgInvitations)
      .where(
        and(
          eq(orgInvitations.id, inviteId),
          eq(orgInvitations.email, req.dbUser!.email.toLowerCase()),
          eq(orgInvitations.status, 'pending'),
        ),
      )
      .limit(1);
    if (!inv) {
      res.status(404).json({ error: 'Invitation not found or already accepted.' });
      return;
    }
    await db
      .update(users)
      .set({ orgId: inv.orgId, role: inv.role })
      .where(eq(users.id, req.dbUser!.id));
    await db
      .update(orgInvitations)
      .set({ status: 'accepted' })
      .where(eq(orgInvitations.id, inv.id));

    await logAudit(inv.orgId, req.dbUser!.id, 'team.invite_accepted', 'org_invitation', inv.id);
    res.json({ success: true });
  } catch (error) {
    console.error('Accept invite error:', error);
    res.status(500).json({ error: 'Could not accept invitation.' });
  }
});

opsRouter.put(
  '/org/settings',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    const parsed = createOrgSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid organization settings.' });
      return;
    }
    try {
      const orgId = req.dbUser!.orgId!;
      const [updated] = await db
        .update(organizations)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
          ...(parsed.data.gstin !== undefined ? { gstin: parsed.data.gstin?.trim().toUpperCase() || null } : {}),
          ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone?.trim() || null } : {}),
          ...(parsed.data.email !== undefined ? { email: parsed.data.email?.trim() || null } : {}),
          ...(parsed.data.address !== undefined ? { address: parsed.data.address?.trim() || null } : {}),
          ...(parsed.data.city !== undefined ? { city: parsed.data.city?.trim() || null } : {}),
          ...(parsed.data.state !== undefined ? { state: parsed.data.state?.trim() || null } : {}),
          ...(parsed.data.invoicePrefix
            ? { invoicePrefix: parsed.data.invoicePrefix.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'COS' }
            : {}),
        })
        .where(eq(organizations.id, orgId))
        .returning();
      res.json({ organization: updated });
    } catch (error) {
      console.error('Failed to update org:', error);
      res.status(500).json({ error: 'Could not update business profile.' });
    }
  },
);

// Team management (enforces user seat limits!)
opsRouter.get('/team', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    const members = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.orgId, orgId))
      .orderBy(users.createdAt);
    const invitations = await db
      .select()
      .from(orgInvitations)
      .where(and(eq(orgInvitations.orgId, orgId), eq(orgInvitations.status, 'pending')))
      .orderBy(desc(orgInvitations.createdAt));
    const entitlements = await getOrgEntitlements(orgId);
    res.json({ members, invitations, entitlements });
  } catch (error) {
    console.error('Failed to list team:', error);
    res.status(500).json({ error: 'Could not load team members.' });
  }
});

const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(['project_manager', 'site_supervisor', 'accountant', 'owner']),
});

opsRouter.post(
  '/team/invite',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    const parsed = inviteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and role.' });
      return;
    }
    try {
      const orgId = req.dbUser!.orgId!;
      await assertUserLimit(orgId);
      const email = parsed.data.email.trim().toLowerCase();

      const [inv] = await db
        .insert(orgInvitations)
        .values({
          orgId,
          email,
          role: parsed.data.role,
          invitedBy: req.dbUser!.id,
          status: 'pending',
        })
        .returning();

      await logAudit(orgId, req.dbUser!.id, 'team.invited', 'org_invitation', inv.id, {
        email,
        role: parsed.data.role,
      });
      res.status(201).json({ invitation: inv });
    } catch (error: unknown) {
      const err = error as Error & { statusCode?: number; code?: string };
      if (err.statusCode === 403) {
        res.status(403).json({ error: err.message, code: err.code });
        return;
      }
      console.error('Invite error:', error);
      res.status(500).json({ error: 'Could not send invitation.' });
    }
  },
);

opsRouter.delete(
  '/team/invitations/:id',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    const id = req.params['id'];
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Invalid invitation ID.' });
      return;
    }
    await db
      .update(orgInvitations)
      .set({ status: 'revoked' })
      .where(and(eq(orgInvitations.id, id), eq(orgInvitations.orgId, req.dbUser!.orgId!)));
    res.json({ success: true });
  },
);

opsRouter.patch(
  '/team/members/:id',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    const id = req.params['id'];
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }
    const schema = z.object({
      role: z.enum(['owner', 'project_manager', 'site_supervisor', 'accountant']).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update payload.' });
      return;
    }
    if (id === req.dbUser!.id && parsed.data.isActive === false) {
      res.status(400).json({ error: 'You cannot deactivate your own owner account.' });
      return;
    }
    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.role ? { role: parsed.data.role } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      })
      .where(and(eq(users.id, id), eq(users.orgId, req.dbUser!.orgId!)))
      .returning();
    res.json({ member: updated });
  },
);

// =========================================================================
// Main Dashboard (100% live DB aggregations)
// =========================================================================
opsRouter.get('/dashboard', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    await syncSystemAlerts(orgId);
    const today = todayIso();

    const [projRows, expRows, invRows, payRows, attRows, matBalances, notifRows, entitlements] =
      await Promise.all([
        db.select().from(projects).where(eq(projects.orgId, orgId)),
        db.select().from(expenses).where(eq(expenses.orgId, orgId)),
        db.select().from(invoices).where(eq(invoices.orgId, orgId)),
        db.select().from(payments).where(eq(payments.orgId, orgId)),
        db.select().from(attendance).where(eq(attendance.orgId, orgId)),
        computeMaterialBalances(orgId),
        db
          .select()
          .from(notifications)
          .where(eq(notifications.orgId, orgId))
          .orderBy(desc(notifications.createdAt))
          .limit(10),
        getOrgEntitlements(orgId),
      ]);

    const totalProjects = projRows.length;
    const activeProjects = projRows.filter((p) => p.status === 'Active').length;
    const completedProjects = projRows.filter((p) => p.status === 'Completed').length;
    const delayedProjects = projRows.filter((p) => p.status === 'Delayed').length;

    const totalContractValue = projRows.reduce((s, p) => s + num(p.contractAmount), 0);
    const totalApprovedBudget = projRows.reduce((s, p) => s + num(p.approvedBudget), 0);
    const totalExpenses = expRows.reduce((s, e) => s + num(e.amount), 0);
    const totalInvoiced = invRows.reduce((s, i) => s + num(i.totalAmount), 0);
    const moneyReceived = payRows.reduce((s, p) => s + num(p.amount), 0);
    const outstandingPayments = Math.max(0, totalInvoiced - moneyReceived);
    const labourWorkingToday = attRows.filter(
      (a) => a.workDate === today && (a.status === 'Present' || a.status === 'Half Day' || a.status === 'Overtime'),
    ).length;
    const lowStockMaterials = matBalances.filter((m) => m.isLowStock);

    // Monthly series (last 6 months)
    const months: string[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const monthlyCashflow = months.map((ym) => {
      const income = payRows
        .filter((p) => p.paymentDate.startsWith(ym))
        .reduce((s, p) => s + num(p.amount), 0);
      const expenditure = expRows
        .filter((e) => e.expenseDate.startsWith(ym))
        .reduce((s, e) => s + num(e.amount), 0);
      const labourCost = attRows
        .filter((a) => a.workDate.startsWith(ym))
        .reduce((s, a) => s + num(a.wageEarned), 0);
      const labelDate = new Date(`${ym}-01T00:00:00`);
      return {
        month: labelDate.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
        income: Math.round(income),
        expenditure: Math.round(expenditure),
        labourCost: Math.round(labourCost),
      };
    });

    // Expense breakdown by category
    const categoryTotals = new Map<string, number>();
    for (const e of expRows) {
      categoryTotals.set(e.category, (categoryTotals.get(e.category) ?? 0) + num(e.amount));
    }
    const expenseByCategory = Array.from(categoryTotals.entries()).map(([category, amount]) => ({
      category,
      amount: Math.round(amount),
    }));

    // Project profitability
    const projectProfitability = projRows.slice(0, 8).map((p) => {
      const pExp = expRows.filter((e) => e.projectId === p.id).reduce((s, e) => s + num(e.amount), 0);
      const pRec = payRows.filter((r) => r.projectId === p.id).reduce((s, r) => s + num(r.amount), 0);
      const pContract = num(p.contractAmount);
      return {
        id: p.id,
        name: p.name.length > 20 ? `${p.name.slice(0, 18)}…` : p.name,
        contract: Math.round(pContract),
        received: Math.round(pRec),
        expenses: Math.round(pExp),
        profit: Math.round(pRec - pExp),
        budgetUtilization: num(p.approvedBudget) > 0 ? Math.round((pExp / num(p.approvedBudget)) * 100) : 0,
      };
    });

    res.json({
      kpis: {
        totalProjects,
        activeProjects,
        completedProjects,
        delayedProjects,
        totalContractValue,
        totalApprovedBudget,
        totalExpenses,
        totalInvoiced,
        moneyReceived,
        outstandingPayments,
        labourWorkingToday,
        lowStockCount: lowStockMaterials.length,
        totalLabourCost: attRows.reduce((s, a) => s + num(a.wageEarned), 0),
      },
      monthlyCashflow,
      expenseByCategory,
      projectProfitability,
      lowStockMaterials: lowStockMaterials.slice(0, 6),
      recentNotifications: notifRows,
      entitlements,
    });
  } catch (error) {
    console.error('Dashboard aggregation failed:', error);
    res.status(500).json({ error: 'Could not load dashboard metrics.' });
  }
});

// =========================================================================
// Clients
// =========================================================================
opsRouter.get('/clients', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    const [clientRows, projRows, invRows, payRows] = await Promise.all([
      db.select().from(clients).where(eq(clients.orgId, orgId)).orderBy(desc(clients.createdAt)),
      db.select().from(projects).where(eq(projects.orgId, orgId)),
      db.select().from(invoices).where(eq(invoices.orgId, orgId)),
      db.select().from(payments).where(eq(payments.orgId, orgId)),
    ]);

    const enriched = clientRows.map((c) => {
      const cProjects = projRows.filter((p) => p.clientId === c.id);
      const cInvoices = invRows.filter((i) => i.clientId === c.id);
      const cPayments = payRows.filter((p) => p.clientId === c.id);
      const contractTotal = cProjects.reduce((s, p) => s + num(p.contractAmount), 0);
      const invoicedTotal = cInvoices.reduce((s, i) => s + num(i.totalAmount), 0);
      const paidTotal = cPayments.reduce((s, p) => s + num(p.amount), 0);
      return {
        ...c,
        projectCount: cProjects.length,
        contractTotal,
        invoicedTotal,
        paidTotal,
        outstandingBalance: Math.max(0, invoicedTotal - paidTotal),
      };
    });

    res.json({ clients: enriched });
  } catch (error) {
    console.error('Clients fetch error:', error);
    res.status(500).json({ error: 'Could not load clients.' });
  }
});

const clientSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().max(24).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  address: z.string().max(240).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
});

opsRouter.post(
  '/clients',
  requireAuth,
  requireOrg,
  requireRole(['owner', 'project_manager', 'accountant']),
  async (req: AuthRequest, res: Response) => {
    const parsed = clientSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter valid client details.' });
      return;
    }
    const [created] = await db
      .insert(clients)
      .values({
        orgId: req.dbUser!.orgId!,
        name: parsed.data.name.trim(),
        phone: parsed.data.phone?.trim() || null,
        email: parsed.data.email?.trim() || null,
        address: parsed.data.address?.trim() || null,
        gstin: parsed.data.gstin?.trim().toUpperCase() || null,
      })
      .returning();
    res.status(201).json({ client: created });
  },
);

// =========================================================================
// Projects (enforces subscription project limit!)
// =========================================================================
opsRouter.get('/projects', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    const [projRows, clientRows, expRows, payRows, userRows] = await Promise.all([
      db.select().from(projects).where(eq(projects.orgId, orgId)).orderBy(desc(projects.createdAt)),
      db.select().from(clients).where(eq(clients.orgId, orgId)),
      db.select().from(expenses).where(eq(expenses.orgId, orgId)),
      db.select().from(payments).where(eq(payments.orgId, orgId)),
      db
        .select({ id: users.id, fullName: users.fullName })
        .from(users)
        .where(eq(users.orgId, orgId)),
    ]);

    const clientMap = new Map(clientRows.map((c) => [c.id, c.name]));
    const managerMap = new Map(userRows.map((u) => [u.id, u.fullName]));

    const enriched = projRows.map((p) => {
      const totalSpent = expRows
        .filter((e) => e.projectId === p.id)
        .reduce((s, e) => s + num(e.amount), 0);
      const totalReceived = payRows
        .filter((r) => r.projectId === p.id)
        .reduce((s, r) => s + num(r.amount), 0);
      const budget = num(p.approvedBudget);
      return {
        ...p,
        clientName: p.clientId ? clientMap.get(p.clientId) ?? 'Unassigned' : 'Internal',
        managerName: p.managerId ? managerMap.get(p.managerId) ?? 'Unassigned' : 'Unassigned',
        totalSpent,
        totalReceived,
        budgetUtilization: budget > 0 ? Math.round((totalSpent / budget) * 100) : 0,
      };
    });
    res.json({ projects: enriched });
  } catch (error) {
    console.error('Projects list error:', error);
    res.status(500).json({ error: 'Could not load projects.' });
  }
});

const projectSchema = z.object({
  name: z.string().min(2).max(150),
  clientId: z.string().uuid().optional().nullable().or(z.literal('')),
  siteAddress: z.string().min(3).max(240),
  contractAmount: z.number().min(0),
  approvedBudget: z.number().min(0),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedCompletionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  managerId: z.string().uuid().optional().nullable().or(z.literal('')),
  status: z.enum(['Planning', 'Active', 'On Hold', 'Delayed', 'Completed']).default('Planning'),
  completionPct: z.number().int().min(0).max(100).default(0),
  description: z.string().max(1000).optional().nullable(),
});

opsRouter.post(
  '/projects',
  requireAuth,
  requireOrg,
  requireRole(['owner', 'project_manager']),
  async (req: AuthRequest, res: Response) => {
    const parsed = projectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please fill in all required project details accurately.' });
      return;
    }
    try {
      const orgId = req.dbUser!.orgId!;
      await assertProjectLimit(orgId);

      const [created] = await db
        .insert(projects)
        .values({
          orgId,
          name: parsed.data.name.trim(),
          clientId: parsed.data.clientId || null,
          siteAddress: parsed.data.siteAddress.trim(),
          contractAmount: toMoney(parsed.data.contractAmount),
          approvedBudget: toMoney(parsed.data.approvedBudget),
          startDate: parsed.data.startDate,
          expectedCompletionDate: parsed.data.expectedCompletionDate,
          managerId: parsed.data.managerId || req.dbUser!.id,
          status: parsed.data.status,
          completionPct: parsed.data.completionPct,
          description: parsed.data.description?.trim() || null,
        })
        .returning();

      await logAudit(orgId, req.dbUser!.id, 'project.created', 'project', created.id, {
        name: created.name,
      });
      res.status(201).json({ project: created });
    } catch (error: unknown) {
      const err = error as Error & { statusCode?: number; code?: string };
      if (err.statusCode === 403) {
        res.status(403).json({ error: err.message, code: err.code });
        return;
      }
      console.error('Create project error:', error);
      res.status(500).json({ error: 'Could not create project.' });
    }
  },
);

opsRouter.patch(
  '/projects/:id',
  requireAuth,
  requireOrg,
  requireRole(['owner', 'project_manager']),
  async (req: AuthRequest, res: Response) => {
    const id = req.params['id'];
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }
    const parsed = projectSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project update fields.' });
      return;
    }
    const orgId = req.dbUser!.orgId!;
    const [updated] = await db
      .update(projects)
      .set({
        ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.siteAddress ? { siteAddress: parsed.data.siteAddress.trim() } : {}),
        ...(parsed.data.clientId !== undefined ? { clientId: parsed.data.clientId || null } : {}),
        ...(parsed.data.managerId !== undefined ? { managerId: parsed.data.managerId || null } : {}),
        ...(parsed.data.contractAmount !== undefined ? { contractAmount: toMoney(parsed.data.contractAmount) } : {}),
        ...(parsed.data.approvedBudget !== undefined ? { approvedBudget: toMoney(parsed.data.approvedBudget) } : {}),
        ...(parsed.data.startDate ? { startDate: parsed.data.startDate } : {}),
        ...(parsed.data.expectedCompletionDate ? { expectedCompletionDate: parsed.data.expectedCompletionDate } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.completionPct !== undefined ? { completionPct: parsed.data.completionPct } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description?.trim() || null } : {}),
      })
      .where(and(eq(projects.id, id), eq(projects.orgId, orgId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: updated });
  },
);

opsRouter.delete(
  '/projects/:id',
  requireAuth,
  requireOrg,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    const id = req.params['id'];
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }
    await db
      .delete(projects)
      .where(and(eq(projects.id, id), eq(projects.orgId, req.dbUser!.orgId!)));
    res.json({ success: true });
  },
);

// Project Workspace detail
opsRouter.get('/projects/:id/workspace', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const id = req.params['id'];
  if (!isUuid(id)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  try {
    const orgId = req.dbUser!.orgId!;
    const [proj] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.orgId, orgId)))
      .limit(1);
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const [projTasks, projReports, projAtt, projInvTx, projExp, projInvoices, projPayments, projDocs] =
      await Promise.all([
        db.select().from(tasks).where(and(eq(tasks.orgId, orgId), eq(tasks.projectId, id))).orderBy(desc(tasks.createdAt)),
        db.select().from(dailyReports).where(and(eq(dailyReports.orgId, orgId), eq(dailyReports.projectId, id))).orderBy(desc(dailyReports.reportDate)),
        db.select().from(attendance).where(and(eq(attendance.orgId, orgId), eq(attendance.projectId, id))).orderBy(desc(attendance.workDate)),
        db.select().from(inventoryTransactions).where(and(eq(inventoryTransactions.orgId, orgId), eq(inventoryTransactions.projectId, id))).orderBy(desc(inventoryTransactions.txDate)),
        db.select().from(expenses).where(and(eq(expenses.orgId, orgId), eq(expenses.projectId, id))).orderBy(desc(expenses.expenseDate)),
        db.select().from(invoices).where(and(eq(invoices.orgId, orgId), eq(invoices.projectId, id))).orderBy(desc(invoices.issueDate)),
        db.select().from(payments).where(and(eq(payments.orgId, orgId), eq(payments.projectId, id))).orderBy(desc(payments.paymentDate)),
        db.select().from(documents).where(and(eq(documents.orgId, orgId), eq(documents.projectId, id))).orderBy(desc(documents.createdAt)),
      ]);

    const totalExpenses = projExp.reduce((s, e) => s + num(e.amount), 0);
    const totalReceived = projPayments.reduce((s, p) => s + num(p.amount), 0);
    const totalLabourWage = projAtt.reduce((s, a) => s + num(a.wageEarned), 0);

    res.json({
      project: proj,
      metrics: {
        totalExpenses,
        totalReceived,
        totalLabourWage,
        budgetUtilization: num(proj.approvedBudget) > 0 ? Math.round((totalExpenses / num(proj.approvedBudget)) * 100) : 0,
      },
      tasks: projTasks,
      dailyReports: projReports,
      attendance: projAtt,
      materialTransactions: projInvTx,
      expenses: projExp,
      invoices: projInvoices,
      payments: projPayments,
      documents: projDocs,
    });
  } catch (error) {
    console.error('Project workspace error:', error);
    res.status(500).json({ error: 'Could not load project workspace.' });
  }
});

// Tasks
opsRouter.post('/projects/:id/tasks', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const projectId = req.params['id'];
  if (!isUuid(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  const schema = z.object({
    title: z.string().min(2).max(160),
    milestone: z.string().max(100).optional().nullable(),
    dueDate: z.string().optional().nullable(),
    status: z.enum(['Pending', 'In Progress', 'Completed']).default('Pending'),
    progressPct: z.number().int().min(0).max(100).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task details.' });
    return;
  }
  const [created] = await db
    .insert(tasks)
    .values({
      orgId: req.dbUser!.orgId!,
      projectId,
      title: parsed.data.title.trim(),
      milestone: parsed.data.milestone?.trim() || null,
      dueDate: parsed.data.dueDate || null,
      status: parsed.data.status,
      progressPct: parsed.data.progressPct,
    })
    .returning();
  res.status(201).json({ task: created });
});

opsRouter.patch('/tasks/:id', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const id = req.params['id'];
  if (!isUuid(id)) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const schema = z.object({
    status: z.enum(['Pending', 'In Progress', 'Completed']).optional(),
    progressPct: z.number().int().min(0).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task update.' });
    return;
  }
  const [updated] = await db
    .update(tasks)
    .set({
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.progressPct !== undefined ? { progressPct: parsed.data.progressPct } : {}),
    })
    .where(and(eq(tasks.id, id), eq(tasks.orgId, req.dbUser!.orgId!)))
    .returning();
  res.json({ task: updated });
});

// Documents & Site Photos
opsRouter.post('/projects/:id/documents', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const projectId = req.params['id'];
  if (!isUuid(projectId)) {
    res.status(400).json({ error: 'Invalid project ID.' });
    return;
  }
  const schema = z.object({
    title: z.string().min(2).max(140),
    category: z.enum(['Drawing', 'Contract', 'Permit', 'Photo', 'Receipt', 'Report']).default('Photo'),
    fileUrl: z.string().min(1).max(2000),
    mimeType: z.string().max(100).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid document metadata.' });
    return;
  }
  const safeUrl = sanitizeUrl(parsed.data.fileUrl);
  if (!safeUrl) {
    res.status(400).json({ error: 'Only http(s) or relative document URLs are allowed.' });
    return;
  }
  const [created] = await db
    .insert(documents)
    .values({
      orgId: req.dbUser!.orgId!,
      projectId,
      title: parsed.data.title.trim(),
      category: parsed.data.category,
      fileUrl: safeUrl,
      mimeType: parsed.data.mimeType || null,
      uploadedBy: req.dbUser!.id,
    })
    .returning();
  res.status(201).json({ document: created });
});

// =========================================================================
// Daily Site Progress Reports
// =========================================================================
opsRouter.get('/daily-reports', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const orgId = req.dbUser!.orgId!;
  const projectId = typeof req.query['projectId'] === 'string' ? req.query['projectId'] : undefined;
  const cond = projectId && isUuid(projectId)
    ? and(eq(dailyReports.orgId, orgId), eq(dailyReports.projectId, projectId))
    : eq(dailyReports.orgId, orgId);

  const [rows, projRows] = await Promise.all([
    db.select().from(dailyReports).where(cond).orderBy(desc(dailyReports.reportDate), desc(dailyReports.createdAt)),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.orgId, orgId)),
  ]);
  const projMap = new Map(projRows.map((p) => [p.id, p.name]));
  res.json({ reports: rows.map((r) => ({ ...r, projectName: projMap.get(r.projectId) ?? 'Project' })) });
});

const dailyReportSchema = z.object({
  projectId: z.string().uuid(),
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  workCompleted: z.string().min(3).max(2000),
  workInProgress: z.string().max(1500).optional().nullable(),
  workersPresent: z.number().int().min(0).max(5000),
  materialsConsumed: z.string().max(1000).optional().nullable(),
  machineryUsed: z.string().max(800).optional().nullable(),
  siteProblems: z.string().max(1000).optional().nullable(),
  tomorrowPlan: z.string().max(1500).optional().nullable(),
  remarks: z.string().max(1000).optional().nullable(),
  photoUrls: z.array(z.string()).max(10).optional().default([]),
});

opsRouter.post('/daily-reports', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const parsed = dailyReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete the required daily report fields.' });
    return;
  }
  const orgId = req.dbUser!.orgId!;
  const safePhotos = parsed.data.photoUrls
    .map((u) => sanitizeUrl(u))
    .filter((u): u is string => Boolean(u));

  const [created] = await db
    .insert(dailyReports)
    .values({
      orgId,
      projectId: parsed.data.projectId,
      authorId: req.dbUser!.id,
      reportDate: parsed.data.reportDate,
      workCompleted: parsed.data.workCompleted.trim(),
      workInProgress: parsed.data.workInProgress?.trim() || null,
      workersPresent: parsed.data.workersPresent,
      materialsConsumed: parsed.data.materialsConsumed?.trim() || null,
      machineryUsed: parsed.data.machineryUsed?.trim() || null,
      siteProblems: parsed.data.siteProblems?.trim() || null,
      tomorrowPlan: parsed.data.tomorrowPlan?.trim() || null,
      remarks: parsed.data.remarks?.trim() || null,
      photoUrls: safePhotos,
    })
    .returning();

  await createNotification(
    orgId,
    'site_report',
    'New daily site report submitted',
    `${req.dbUser!.fullName} logged progress for ${parsed.data.reportDate} (${parsed.data.workersPresent} workers).`,
    parsed.data.siteProblems ? 'warning' : 'info',
  );
  res.status(201).json({ report: created });
});

// =========================================================================
// Labour Management, Attendance & Advances
// =========================================================================
opsRouter.get('/labour', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    const [workers, attRows, payRows, projRows] = await Promise.all([
      db.select().from(labourers).where(eq(labourers.orgId, orgId)).orderBy(labourers.name),
      db.select().from(attendance).where(eq(attendance.orgId, orgId)).orderBy(desc(attendance.workDate)),
      db.select().from(labourPayments).where(eq(labourPayments.orgId, orgId)).orderBy(desc(labourPayments.paymentDate)),
      db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.orgId, orgId)),
    ]);

    const projMap = new Map(projRows.map((p) => [p.id, p.name]));
    const enriched = workers.map((w) => {
      const wAtt = attRows.filter((a) => a.labourerId === w.id);
      const wPay = payRows.filter((p) => p.labourerId === w.id);
      const totalEarned = wAtt.reduce((s, a) => s + num(a.wageEarned), 0);
      const totalPaid = wPay.reduce((s, p) => s + num(p.amount), 0);
      const advances = wPay
        .filter((p) => p.paymentType === 'advance')
        .reduce((s, p) => s + num(p.amount), 0);
      const daysWorked = wAtt.reduce(
        (s, a) => s + (a.status === 'Half Day' ? 0.5 : a.status === 'Absent' ? 0 : 1),
        0,
      );
      return {
        ...w,
        daysWorked,
        totalEarned,
        totalPaid,
        advances,
        pendingBalance: Math.round((totalEarned - totalPaid) * 100) / 100,
      };
    });

    res.json({
      labourers: enriched,
      recentAttendance: attRows.slice(0, 100).map((a) => ({
        ...a,
        projectName: projMap.get(a.projectId) ?? 'Project',
      })),
      payments: payRows.slice(0, 100),
    });
  } catch (error) {
    console.error('Labour fetch error:', error);
    res.status(500).json({ error: 'Could not load labour records.' });
  }
});

opsRouter.post('/labourers', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    phone: z.string().max(24).optional().nullable(),
    category: z.string().min(2).max(60),
    dailyWageRate: z.number().positive(),
    hourlyOvertimeRate: z.number().min(0).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid worker details.' });
    return;
  }
  const [created] = await db
    .insert(labourers)
    .values({
      orgId: req.dbUser!.orgId!,
      name: parsed.data.name.trim(),
      phone: parsed.data.phone?.trim() || null,
      category: parsed.data.category.trim(),
      dailyWageRate: toMoney(parsed.data.dailyWageRate),
      hourlyOvertimeRate: toMoney(parsed.data.hourlyOvertimeRate),
    })
    .returning();
  res.status(201).json({ labourer: created });
});

opsRouter.post('/attendance', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    projectId: z.string().uuid(),
    labourerId: z.string().uuid(),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(['Present', 'Absent', 'Half Day', 'Overtime']),
    overtimeHours: z.number().min(0).max(16).default(0),
    notes: z.string().max(300).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid attendance entry.' });
    return;
  }
  const orgId = req.dbUser!.orgId!;
  const [worker] = await db
    .select()
    .from(labourers)
    .where(and(eq(labourers.id, parsed.data.labourerId), eq(labourers.orgId, orgId)))
    .limit(1);
  if (!worker) {
    res.status(404).json({ error: 'Worker not found.' });
    return;
  }

  const daily = num(worker.dailyWageRate);
  const otRate = num(worker.hourlyOvertimeRate) || daily / 8;
  let earned = 0;
  if (parsed.data.status === 'Present') earned = daily;
  else if (parsed.data.status === 'Half Day') earned = daily * 0.5;
  else if (parsed.data.status === 'Overtime') earned = daily + otRate * parsed.data.overtimeHours;

  const [saved] = await db
    .insert(attendance)
    .values({
      orgId,
      projectId: parsed.data.projectId,
      labourerId: parsed.data.labourerId,
      workDate: parsed.data.workDate,
      status: parsed.data.status,
      overtimeHours: toMoney(parsed.data.overtimeHours),
      wageEarned: toMoney(earned),
      notes: parsed.data.notes?.trim() || null,
    })
    .onConflictDoUpdate({
      target: [attendance.orgId, attendance.labourerId, attendance.projectId, attendance.workDate],
      set: {
        status: parsed.data.status,
        overtimeHours: toMoney(parsed.data.overtimeHours),
        wageEarned: toMoney(earned),
        notes: parsed.data.notes?.trim() || null,
      },
    })
    .returning();

  // Auto-log labour expense entry for visibility in financial reports when positive
  if (earned > 0) {
    await db.insert(expenses).values({
      orgId,
      projectId: parsed.data.projectId,
      category: 'Labour',
      amount: toMoney(earned),
      expenseDate: parsed.data.workDate,
      vendor: worker.name,
      paymentMethod: 'Cash',
      description: `Auto-calculated wage (${parsed.data.status}${parsed.data.overtimeHours ? `, ${parsed.data.overtimeHours}h OT` : ''})`,
      createdBy: req.dbUser!.id,
    });
  }

  res.status(201).json({ attendance: saved });
});

opsRouter.post('/labour-payments', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    labourerId: z.string().uuid(),
    projectId: z.string().uuid().optional().nullable().or(z.literal('')),
    paymentType: z.enum(['wage', 'advance']),
    amount: z.number().positive(),
    paymentMethod: z.enum(['UPI', 'Cash', 'Cheque', 'Bank Transfer']).default('Cash'),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().max(300).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payment details.' });
    return;
  }
  const [created] = await db
    .insert(labourPayments)
    .values({
      orgId: req.dbUser!.orgId!,
      labourerId: parsed.data.labourerId,
      projectId: parsed.data.projectId || null,
      paymentType: parsed.data.paymentType,
      amount: toMoney(parsed.data.amount),
      paymentMethod: parsed.data.paymentMethod,
      paymentDate: parsed.data.paymentDate,
      notes: parsed.data.notes?.trim() || null,
    })
    .returning();
  res.status(201).json({ payment: created });
});

// =========================================================================
// Suppliers & Subcontractors
// =========================================================================
opsRouter.get('/suppliers', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const orgId = req.dbUser!.orgId!;
  const [supRows, txRows, spRows] = await Promise.all([
    db.select().from(suppliers).where(eq(suppliers.orgId, orgId)).orderBy(desc(suppliers.createdAt)),
    db.select().from(inventoryTransactions).where(eq(inventoryTransactions.orgId, orgId)),
    db.select().from(supplierPayments).where(eq(supplierPayments.orgId, orgId)).orderBy(desc(supplierPayments.paymentDate)),
  ]);

  const enriched = supRows.map((s) => {
    const purchased = txRows
      .filter((t) => t.supplierId === s.id && t.txType === 'purchase')
      .reduce((acc, t) => acc + num(t.totalAmount), 0);
    const paid = spRows
      .filter((p) => p.supplierId === s.id)
      .reduce((acc, p) => acc + num(p.amount), 0);
    const baseObligation = s.type === 'subcontractor' ? num(s.contractAmount) : purchased;
    return {
      ...s,
      totalPurchased: purchased,
      totalPaid: paid,
      outstandingBalance: Math.max(0, baseObligation - paid),
    };
  });
  res.json({ suppliers: enriched, payments: spRows });
});

opsRouter.post('/suppliers', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    type: z.enum(['supplier', 'subcontractor']).default('supplier'),
    phone: z.string().max(24).optional().nullable(),
    email: z.string().email().optional().or(z.literal('')).nullable(),
    address: z.string().max(240).optional().nullable(),
    gstin: z.string().max(20).optional().nullable(),
    category: z.string().max(80).optional().nullable(),
    contractAmount: z.number().min(0).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid supplier details.' });
    return;
  }
  const [created] = await db
    .insert(suppliers)
    .values({
      orgId: req.dbUser!.orgId!,
      name: parsed.data.name.trim(),
      type: parsed.data.type,
      phone: parsed.data.phone?.trim() || null,
      email: parsed.data.email?.trim() || null,
      address: parsed.data.address?.trim() || null,
      gstin: parsed.data.gstin?.trim().toUpperCase() || null,
      category: parsed.data.category?.trim() || null,
      contractAmount: toMoney(parsed.data.contractAmount),
    })
    .returning();
  res.status(201).json({ supplier: created });
});

opsRouter.post('/supplier-payments', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    supplierId: z.string().uuid(),
    projectId: z.string().uuid().optional().nullable().or(z.literal('')),
    amount: z.number().positive(),
    paymentMethod: z.enum(['UPI', 'Cash', 'Cheque', 'Bank Transfer']).default('Bank Transfer'),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reference: z.string().max(100).optional().nullable(),
    notes: z.string().max(300).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid supplier payment.' });
    return;
  }
  const [created] = await db
    .insert(supplierPayments)
    .values({
      orgId: req.dbUser!.orgId!,
      supplierId: parsed.data.supplierId,
      projectId: parsed.data.projectId || null,
      amount: toMoney(parsed.data.amount),
      paymentMethod: parsed.data.paymentMethod,
      paymentDate: parsed.data.paymentDate,
      reference: parsed.data.reference?.trim() || null,
      notes: parsed.data.notes?.trim() || null,
    })
    .returning();
  res.status(201).json({ payment: created });
});

// =========================================================================
// Materials & Inventory Transactions
// =========================================================================
opsRouter.get('/materials', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const orgId = req.dbUser!.orgId!;
  const [balances, txs, projRows, supRows] = await Promise.all([
    computeMaterialBalances(orgId),
    db
      .select()
      .from(inventoryTransactions)
      .where(eq(inventoryTransactions.orgId, orgId))
      .orderBy(desc(inventoryTransactions.txDate), desc(inventoryTransactions.createdAt))
      .limit(100),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.orgId, orgId)),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.orgId, orgId)),
  ]);
  const projMap = new Map(projRows.map((p) => [p.id, p.name]));
  const supMap = new Map(supRows.map((s) => [s.id, s.name]));
  const matMap = new Map(balances.map((m) => [m.id, m.name]));

  res.json({
    materials: balances.map((m) => ({
      ...m,
      supplierName: m.supplierId ? supMap.get(m.supplierId) ?? null : null,
    })),
    transactions: txs.map((t) => ({
      ...t,
      materialName: matMap.get(t.materialId) ?? 'Material',
      projectName: t.projectId ? projMap.get(t.projectId) ?? null : null,
      supplierName: t.supplierId ? supMap.get(t.supplierId) ?? null : null,
    })),
  });
});

opsRouter.post('/materials', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    unit: z.enum(['bags', 'kg', 'tonnes', 'cu.ft', 'cu.m', 'pieces', 'litres']),
    openingStock: z.number().min(0),
    reorderLevel: z.number().min(0).default(10),
    defaultUnitPrice: z.number().min(0).default(0),
    supplierId: z.string().uuid().optional().nullable().or(z.literal('')),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid material details.' });
    return;
  }
  const [created] = await db
    .insert(materials)
    .values({
      orgId: req.dbUser!.orgId!,
      name: parsed.data.name.trim(),
      unit: parsed.data.unit,
      openingStock: toMoney(parsed.data.openingStock),
      reorderLevel: toMoney(parsed.data.reorderLevel),
      defaultUnitPrice: toMoney(parsed.data.defaultUnitPrice),
      supplierId: parsed.data.supplierId || null,
    })
    .returning();
  res.status(201).json({ material: created });
});

opsRouter.post('/inventory-transactions', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    materialId: z.string().uuid(),
    projectId: z.string().uuid().optional().nullable().or(z.literal('')),
    supplierId: z.string().uuid().optional().nullable().or(z.literal('')),
    txType: z.enum(['purchase', 'consumption', 'adjustment']),
    quantity: z.number().positive(),
    unitPrice: z.number().min(0).default(0),
    txDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().max(400).optional().nullable(),
    logExpense: z.boolean().optional().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid inventory transaction.' });
    return;
  }
  const orgId = req.dbUser!.orgId!;
  const [mat] = await db
    .select()
    .from(materials)
    .where(and(eq(materials.id, parsed.data.materialId), eq(materials.orgId, orgId)))
    .limit(1);
  if (!mat) {
    res.status(404).json({ error: 'Material not found.' });
    return;
  }

  const totalAmount = parsed.data.quantity * parsed.data.unitPrice;
  const [tx] = await db
    .insert(inventoryTransactions)
    .values({
      orgId,
      materialId: parsed.data.materialId,
      projectId: parsed.data.projectId || null,
      supplierId: parsed.data.supplierId || null,
      txType: parsed.data.txType,
      quantity: toMoney(parsed.data.quantity),
      unitPrice: toMoney(parsed.data.unitPrice),
      totalAmount: toMoney(totalAmount),
      txDate: parsed.data.txDate,
      notes: parsed.data.notes?.trim() || null,
    })
    .returning();

  if (parsed.data.txType === 'purchase' && parsed.data.logExpense && totalAmount > 0) {
    await db.insert(expenses).values({
      orgId,
      projectId: parsed.data.projectId || null,
      category: 'Material',
      amount: toMoney(totalAmount),
      expenseDate: parsed.data.txDate,
      vendor: mat.name,
      paymentMethod: 'Bank Transfer',
      description: `Purchased ${parsed.data.quantity} ${mat.unit} of ${mat.name}`,
      createdBy: req.dbUser!.id,
    });
  }

  // Trigger low stock notification if below reorder level
  const updatedBalances = await computeMaterialBalances(orgId);
  const current = updatedBalances.find((m) => m.id === mat.id);
  if (current?.isLowStock) {
    await createNotification(
      orgId,
      'low_stock',
      `Low stock: ${mat.name}`,
      `Available stock dropped to ${current.availableStock} ${mat.unit} (reorder level: ${mat.reorderLevel}).`,
      'warning',
    );
  }

  res.status(201).json({ transaction: tx, availableStock: current?.availableStock ?? 0 });
});

// =========================================================================
// Expenses
// =========================================================================
opsRouter.get('/expenses', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const orgId = req.dbUser!.orgId!;
  const [rows, projRows] = await Promise.all([
    db.select().from(expenses).where(eq(expenses.orgId, orgId)).orderBy(desc(expenses.expenseDate), desc(expenses.createdAt)),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.orgId, orgId)),
  ]);
  const projMap = new Map(projRows.map((p) => [p.id, p.name]));
  res.json({
    expenses: rows.map((e) => ({
      ...e,
      projectName: e.projectId ? projMap.get(e.projectId) ?? 'Project' : 'General Overhead',
    })),
  });
});

opsRouter.post('/expenses', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    projectId: z.string().uuid().optional().nullable().or(z.literal('')),
    category: z.enum([
      'Labour',
      'Material',
      'Transportation',
      'Fuel',
      'Machinery',
      'Equipment Rental',
      'Electricity',
      'Miscellaneous',
    ]),
    amount: z.number().positive(),
    expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    vendor: z.string().max(120).optional().nullable(),
    paymentMethod: z.enum(['UPI', 'Cash', 'Cheque', 'Bank Transfer']).default('UPI'),
    description: z.string().max(500).optional().nullable(),
    receiptUrl: z.string().max(1000).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid expense details.' });
    return;
  }
  const [created] = await db
    .insert(expenses)
    .values({
      orgId: req.dbUser!.orgId!,
      projectId: parsed.data.projectId || null,
      category: parsed.data.category,
      amount: toMoney(parsed.data.amount),
      expenseDate: parsed.data.expenseDate,
      vendor: parsed.data.vendor?.trim() || null,
      paymentMethod: parsed.data.paymentMethod,
      description: parsed.data.description?.trim() || null,
      receiptUrl: sanitizeUrl(parsed.data.receiptUrl),
      createdBy: req.dbUser!.id,
    })
    .returning();
  res.status(201).json({ expense: created });
});

opsRouter.delete(
  '/expenses/:id',
  requireAuth,
  requireOrg,
  requireRole(['owner', 'accountant']),
  async (req: AuthRequest, res: Response) => {
    const id = req.params['id'];
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Invalid expense ID.' });
      return;
    }
    await db
      .delete(expenses)
      .where(and(eq(expenses.id, id), eq(expenses.orgId, req.dbUser!.orgId!)));
    res.json({ success: true });
  },
);

// =========================================================================
// Invoices & Partial Payments (GST Ready)
// =========================================================================
opsRouter.get('/invoices', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const orgId = req.dbUser!.orgId!;
  await syncSystemAlerts(orgId);
  const [invRows, payRows, clientRows, projRows] = await Promise.all([
    db.select().from(invoices).where(eq(invoices.orgId, orgId)).orderBy(desc(invoices.issueDate), desc(invoices.createdAt)),
    db.select().from(payments).where(eq(payments.orgId, orgId)).orderBy(desc(payments.paymentDate)),
    db.select().from(clients).where(eq(clients.orgId, orgId)),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.orgId, orgId)),
  ]);

  const clientMap = new Map(clientRows.map((c) => [c.id, c]));
  const projMap = new Map(projRows.map((p) => [p.id, p.name]));

  const enriched = invRows.map((inv) => {
    const invPays = payRows.filter((p) => p.invoiceId === inv.id);
    const paidAmount = invPays.reduce((s, p) => s + num(p.amount), 0);
    const balanceDue = Math.max(0, num(inv.totalAmount) - paidAmount);
    const client = clientMap.get(inv.clientId);
    return {
      ...inv,
      clientName: client?.name ?? 'Client',
      clientGstin: client?.gstin ?? null,
      clientAddress: client?.address ?? null,
      clientPhone: client?.phone ?? null,
      projectName: inv.projectId ? projMap.get(inv.projectId) ?? 'Project' : 'General',
      paidAmount,
      balanceDue,
      payments: invPays,
    };
  });

  res.json({ invoices: enriched, payments: payRows });
});

opsRouter.post(
  '/invoices',
  requireAuth,
  requireOrg,
  requireRole(['owner', 'project_manager', 'accountant']),
  async (req: AuthRequest, res: Response) => {
    const lineItemSchema = z.object({
      description: z.string().min(2).max(200),
      quantity: z.number().positive(),
      unit: z.string().max(30).default('ls'),
      rate: z.number().min(0),
    });
    const schema = z.object({
      clientId: z.string().uuid(),
      projectId: z.string().uuid().optional().nullable().or(z.literal('')),
      issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      lineItems: z.array(lineItemSchema).min(1).max(30),
      discountAmount: z.number().min(0).default(0),
      gstRate: z.number().min(0).max(28).default(18),
      notes: z.string().max(500).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter valid invoice line items and dates.' });
      return;
    }

    const orgId = req.dbUser!.orgId!;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    const [countRow] = await db
      .select({ cnt: sql<number>`COUNT(*)::int` })
      .from(invoices)
      .where(eq(invoices.orgId, orgId));
    const seq = (countRow?.cnt ?? 0) + 1;
    const fy = new Date(parsed.data.issueDate).getFullYear();
    const invoiceNumber = `${org?.invoicePrefix || 'COS'}-${fy}-${String(seq).padStart(3, '0')}`;

    const items = parsed.data.lineItems.map((it) => ({
      ...it,
      amount: Math.round((it.quantity * it.rate + Number.EPSILON) * 100) / 100,
    }));
    const subtotal = items.reduce((s, it) => s + it.amount, 0);
    const taxable = Math.max(0, subtotal - parsed.data.discountAmount);
    const gstAmount = Math.round(((taxable * parsed.data.gstRate) / 100 + Number.EPSILON) * 100) / 100;
    const totalAmount = Math.round((taxable + gstAmount + Number.EPSILON) * 100) / 100;
    const status = parsed.data.dueDate < todayIso() ? 'Overdue' : 'Sent';

    const [created] = await db
      .insert(invoices)
      .values({
        orgId,
        projectId: parsed.data.projectId || null,
        clientId: parsed.data.clientId,
        invoiceNumber,
        issueDate: parsed.data.issueDate,
        dueDate: parsed.data.dueDate,
        lineItems: items,
        subtotal: toMoney(subtotal),
        discountAmount: toMoney(parsed.data.discountAmount),
        gstRate: toMoney(parsed.data.gstRate),
        gstAmount: toMoney(gstAmount),
        totalAmount: toMoney(totalAmount),
        status,
        notes: parsed.data.notes?.trim() || null,
      })
      .returning();

    await logAudit(orgId, req.dbUser!.id, 'invoice.created', 'invoice', created.id, {
      invoiceNumber,
      totalAmount,
    });
    res.status(201).json({ invoice: created });
  },
);

opsRouter.post(
  '/invoices/:id/payments',
  requireAuth,
  requireOrg,
  requireRole(['owner', 'project_manager', 'accountant']),
  async (req: AuthRequest, res: Response) => {
    const invoiceId = req.params['id'];
    if (!isUuid(invoiceId)) {
      res.status(400).json({ error: 'Invalid invoice ID.' });
      return;
    }
    const schema = z.object({
      amount: z.number().positive(),
      paymentMethod: z.enum(['UPI', 'Cash', 'Cheque', 'Bank Transfer']),
      paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reference: z.string().max(120).optional().nullable(),
      notes: z.string().max(300).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment amount or date.' });
      return;
    }
    const orgId = req.dbUser!.orgId!;
    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.orgId, orgId)))
      .limit(1);
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }

    const [payment] = await db
      .insert(payments)
      .values({
        orgId,
        invoiceId,
        projectId: inv.projectId,
        clientId: inv.clientId,
        amount: toMoney(parsed.data.amount),
        paymentMethod: parsed.data.paymentMethod,
        paymentDate: parsed.data.paymentDate,
        reference: parsed.data.reference?.trim() || null,
        notes: parsed.data.notes?.trim() || null,
      })
      .returning();

    const updatedInvoice = await recalculateInvoiceStatus(orgId, invoiceId);
    res.status(201).json({ payment, invoice: updatedInvoice });
  },
);

// =========================================================================
// Notifications
// =========================================================================
opsRouter.get('/notifications', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.orgId, req.dbUser!.orgId!))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
  res.json({ notifications: rows });
});

opsRouter.post('/notifications/:id/read', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  const id = req.params['id'];
  if (!isUuid(id)) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, id), eq(notifications.orgId, req.dbUser!.orgId!)));
  res.json({ success: true });
});

// =========================================================================
// Reports Data (for PDF & Excel exports)
// =========================================================================
opsRouter.get('/reports/summary', requireAuth, requireOrg, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.dbUser!.orgId!;
    const [projRows, expRows, invRows, payRows, attRows, matBalances, supRows, spRows] =
      await Promise.all([
        db.select().from(projects).where(eq(projects.orgId, orgId)),
        db.select().from(expenses).where(eq(expenses.orgId, orgId)),
        db.select().from(invoices).where(eq(invoices.orgId, orgId)),
        db.select().from(payments).where(eq(payments.orgId, orgId)),
        db.select().from(attendance).where(eq(attendance.orgId, orgId)),
        computeMaterialBalances(orgId),
        db.select().from(suppliers).where(eq(suppliers.orgId, orgId)),
        db.select().from(supplierPayments).where(eq(supplierPayments.orgId, orgId)),
      ]);

    const projectReport = projRows.map((p) => {
      const actualExpense = expRows.filter((e) => e.projectId === p.id).reduce((s, e) => s + num(e.amount), 0);
      const received = payRows.filter((r) => r.projectId === p.id).reduce((s, r) => s + num(r.amount), 0);
      const labourCost = attRows.filter((a) => a.projectId === p.id).reduce((s, a) => s + num(a.wageEarned), 0);
      const contract = num(p.contractAmount);
      const budget = num(p.approvedBudget);
      return {
        name: p.name,
        status: p.status,
        estimatedContract: contract,
        approvedBudget: budget,
        actualReceived: received,
        actualExpense,
        actualLabourCost: labourCost,
        projectedProfit: contract - budget,
        actualProfitToDate: received - actualExpense,
        budgetVariance: budget - actualExpense,
      };
    });

    res.json({
      generatedAt: new Date().toISOString(),
      projectReport,
      expenses: expRows,
      invoices: invRows,
      payments: payRows,
      materials: matBalances,
      suppliers: supRows,
      supplierPayments: spRows,
    });
  } catch (error) {
    console.error('Report summary error:', error);
    res.status(500).json({ error: 'Could not compile report.' });
  }
});
