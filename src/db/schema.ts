import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export type UserRole = 'owner' | 'project_manager' | 'site_supervisor' | 'accountant';
export type ProjectStatus = 'Planning' | 'Active' | 'On Hold' | 'Delayed' | 'Completed';
export type AttendanceStatus = 'Present' | 'Absent' | 'Half Day' | 'Overtime';
export type PaymentMethod = 'UPI' | 'Cash' | 'Cheque' | 'Bank Transfer';
export type MaterialUnit = 'bags' | 'kg' | 'tonnes' | 'cu.ft' | 'cu.m' | 'pieces' | 'litres';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled';
export type BillingCycle = 'monthly' | 'annual';

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
}

export const subscriptionPlans = pgTable('subscription_plans', {
  code: text('code').primaryKey(), // 'starter' | 'professional' | 'business'
  name: text('name').notNull(),
  tagline: text('tagline').notNull(),
  monthlyPriceInr: numeric('monthly_price_inr', { precision: 10, scale: 2 }).notNull(),
  annualPriceInr: numeric('annual_price_inr', { precision: 10, scale: 2 }).notNull(),
  maxProjects: integer('max_projects').notNull(), // 999 = unlimited fair use
  maxUsers: integer('max_users').notNull(),
  trialDays: integer('trial_days').notNull().default(14),
  features: jsonb('features').$type<string[]>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  gstin: text('gstin'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  city: text('city'),
  state: text('state'),
  invoicePrefix: text('invoice_prefix').notNull().default('COS'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    role: text('role').$type<UserRole>().notNull().default('owner'),
    isSuperAdmin: boolean('is_super_admin').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('users_org_idx').on(t.orgId), index('users_email_idx').on(t.email)],
);

export const orgInvitations = pgTable(
  'org_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    role: text('role').$type<UserRole>().notNull().default('site_supervisor'),
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'revoked'
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('invitations_org_idx').on(t.orgId),
    index('invitations_email_idx').on(t.email),
  ],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    planCode: text('plan_code')
      .references(() => subscriptionPlans.code)
      .notNull()
      .default('professional'),
    status: text('status').$type<SubscriptionStatus>().notNull().default('trialing'),
    billingCycle: text('billing_cycle').$type<BillingCycle>().notNull().default('monthly'),
    trialEndsAt: timestamp('trial_ends_at'),
    currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    razorpaySubscriptionId: text('razorpay_subscription_id'),
    razorpayCustomerId: text('razorpay_customer_id'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('subscriptions_status_idx').on(t.status)],
);

export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: uuid('subscription_id').references(() => subscriptions.id, {
      onDelete: 'set null',
    }),
    planCode: text('plan_code').notNull(),
    billingCycle: text('billing_cycle').$type<BillingCycle>().notNull().default('monthly'),
    amountInr: numeric('amount_inr', { precision: 12, scale: 2 }).notNull(),
    creditAppliedInr: numeric('credit_applied_inr', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('created'), // 'created' | 'captured' | 'failed' | 'refunded'
    paymentMode: text('payment_mode').notNull().default('razorpay'), // 'razorpay' | 'sandbox'
    razorpayOrderId: text('razorpay_order_id').unique(),
    razorpayPaymentId: text('razorpay_payment_id').unique(),
    razorpaySignature: text('razorpay_signature'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('sub_payments_org_idx').on(t.orgId)],
);

export const clients = pgTable(
  'clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    gstin: text('gstin'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('clients_org_idx').on(t.orgId)],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    siteAddress: text('site_address').notNull(),
    contractAmount: numeric('contract_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    approvedBudget: numeric('approved_budget', { precision: 14, scale: 2 }).notNull().default('0.00'),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    expectedCompletionDate: text('expected_completion_date').notNull(),
    managerId: uuid('manager_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status').$type<ProjectStatus>().notNull().default('Planning'),
    completionPct: integer('completion_pct').notNull().default(0),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('projects_org_idx').on(t.orgId), index('projects_status_idx').on(t.status)],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    milestone: text('milestone'),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    dueDate: text('due_date'),
    status: text('status').notNull().default('Pending'), // 'Pending' | 'In Progress' | 'Completed'
    progressPct: integer('progress_pct').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('tasks_org_project_idx').on(t.orgId, t.projectId)],
);

export const dailyReports = pgTable(
  'daily_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    reportDate: text('report_date').notNull(),
    workCompleted: text('work_completed').notNull(),
    workInProgress: text('work_in_progress'),
    workersPresent: integer('workers_present').notNull().default(0),
    materialsConsumed: text('materials_consumed'),
    machineryUsed: text('machinery_used'),
    siteProblems: text('site_problems'),
    tomorrowPlan: text('tomorrow_plan'),
    remarks: text('remarks'),
    photoUrls: jsonb('photo_urls').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('daily_reports_org_project_idx').on(t.orgId, t.projectId)],
);

export const labourers = pgTable(
  'labourers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    category: text('category').notNull(), // Mason, Helper, Carpenter, Bar Bender, Electrician, Plumber, Painter, etc.
    dailyWageRate: numeric('daily_wage_rate', { precision: 10, scale: 2 }).notNull(),
    hourlyOvertimeRate: numeric('hourly_overtime_rate', { precision: 10, scale: 2 })
      .notNull()
      .default('0.00'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('labourers_org_idx').on(t.orgId)],
);

export const attendance = pgTable(
  'attendance',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    labourerId: uuid('labourer_id')
      .references(() => labourers.id, { onDelete: 'cascade' })
      .notNull(),
    workDate: text('work_date').notNull(),
    status: text('status').$type<AttendanceStatus>().notNull().default('Present'),
    overtimeHours: numeric('overtime_hours', { precision: 6, scale: 2 }).notNull().default('0.00'),
    wageEarned: numeric('wage_earned', { precision: 12, scale: 2 }).notNull().default('0.00'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('attendance_unique_idx').on(t.orgId, t.labourerId, t.projectId, t.workDate),
    index('attendance_org_date_idx').on(t.orgId, t.workDate),
  ],
);

export const labourPayments = pgTable(
  'labour_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    labourerId: uuid('labourer_id')
      .references(() => labourers.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    paymentType: text('payment_type').notNull().default('wage'), // 'wage' | 'advance'
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').$type<PaymentMethod>().notNull().default('Cash'),
    paymentDate: text('payment_date').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('labour_payments_org_idx').on(t.orgId, t.labourerId)],
);

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    type: text('type').notNull().default('supplier'), // 'supplier' | 'subcontractor'
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    gstin: text('gstin'),
    category: text('category'), // Cement, Steel, Electrical Subcontract, etc.
    contractAmount: numeric('contract_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('suppliers_org_idx').on(t.orgId)],
);

export const supplierPayments = pgTable(
  'supplier_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    supplierId: uuid('supplier_id')
      .references(() => suppliers.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').$type<PaymentMethod>().notNull().default('Bank Transfer'),
    paymentDate: text('payment_date').notNull(),
    reference: text('reference'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('supplier_payments_org_idx').on(t.orgId, t.supplierId)],
);

export const materials = pgTable(
  'materials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    unit: text('unit').$type<MaterialUnit>().notNull().default('bags'),
    openingStock: numeric('opening_stock', { precision: 14, scale: 2 }).notNull().default('0.00'),
    reorderLevel: numeric('reorder_level', { precision: 14, scale: 2 }).notNull().default('10.00'),
    defaultUnitPrice: numeric('default_unit_price', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('materials_org_idx').on(t.orgId)],
);

export const inventoryTransactions = pgTable(
  'inventory_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    materialId: uuid('material_id')
      .references(() => materials.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    txType: text('tx_type').notNull(), // 'purchase' | 'consumption' | 'adjustment'
    quantity: numeric('quantity', { precision: 14, scale: 2 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    txDate: text('tx_date').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('inv_tx_org_material_idx').on(t.orgId, t.materialId)],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    category: text('category').notNull(), // Labour, Material, Transportation, Fuel, Machinery, Equipment Rental, Electricity, Miscellaneous
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    expenseDate: text('expense_date').notNull(),
    vendor: text('vendor'),
    paymentMethod: text('payment_method').$type<PaymentMethod>().notNull().default('UPI'),
    description: text('description'),
    receiptUrl: text('receipt_url'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('expenses_org_date_idx').on(t.orgId, t.expenseDate)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    clientId: uuid('client_id')
      .references(() => clients.id, { onDelete: 'restrict' })
      .notNull(),
    invoiceNumber: text('invoice_number').notNull(),
    issueDate: text('issue_date').notNull(),
    dueDate: text('due_date').notNull(),
    lineItems: jsonb('line_items').$type<InvoiceLineItem[]>().notNull(),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('18.00'),
    gstAmount: numeric('gst_amount', { precision: 14, scale: 2 }).notNull(),
    totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull(),
    status: text('status').notNull().default('Sent'), // 'Draft' | 'Sent' | 'Partially Paid' | 'Paid' | 'Overdue'
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('invoices_org_number_idx').on(t.orgId, t.invoiceNumber),
    index('invoices_org_client_idx').on(t.orgId, t.clientId),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    invoiceId: uuid('invoice_id')
      .references(() => invoices.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').$type<PaymentMethod>().notNull().default('Bank Transfer'),
    paymentDate: text('payment_date').notNull(),
    reference: text('reference'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('payments_org_invoice_idx').on(t.orgId, t.invoiceId)],
);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: uuid('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').notNull().default('Photo'), // Drawing, Contract, Permit, Photo, Receipt, Report
    fileUrl: text('file_url').notNull(),
    mimeType: text('mime_type'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('documents_org_project_idx').on(t.orgId, t.projectId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // deadline, delayed, overdue_invoice, low_stock, pending_labour, site_report, billing
    title: text('title').notNull(),
    message: text('message').notNull(),
    severity: text('severity').notNull().default('info'), // 'info' | 'warning' | 'urgent'
    isRead: boolean('is_read').notNull().default(false),
    channelReady: jsonb('channel_ready')
      .$type<{ whatsapp: boolean; sms: boolean }>()
      .notNull()
      .default({ whatsapp: false, sms: false }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('notifications_org_idx').on(t.orgId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_logs_org_idx').on(t.orgId)],
);
