export type UserRole = 'owner' | 'project_manager' | 'site_supervisor' | 'accountant';
export type ProjectStatus = 'Planning' | 'Active' | 'On Hold' | 'Delayed' | 'Completed';
export type AttendanceStatus = 'Present' | 'Absent' | 'Half Day' | 'Overtime';
export type PaymentMethod = 'UPI' | 'Cash' | 'Cheque' | 'Bank Transfer';
export type MaterialUnit = 'bags' | 'kg' | 'tonnes' | 'cu.ft' | 'cu.m' | 'pieces' | 'litres';
export type BillingCycle = 'monthly' | 'annual';

export interface PlanInfo {
  code: string;
  name: string;
  tagline: string;
  monthlyPriceInr: string | number;
  annualPriceInr: string | number;
  maxProjects: number;
  maxUsers: number;
  trialDays: number;
  features: string[];
  isActive: boolean;
}

export interface Organization {
  id: string;
  name: string;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  invoicePrefix: string;
}

export interface AppUser {
  id: string;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  orgId: string | null;
  role: UserRole;
  isSuperAdmin: boolean;
  isActive: boolean;
}

export interface Entitlements {
  subscription: {
    id: string;
    planCode: string;
    status: 'trialing' | 'active' | 'past_due' | 'cancelled';
    billingCycle: BillingCycle;
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
  } | null;
  effectiveStatus: string;
  plan: PlanInfo;
  usage: {
    activeProjects: number;
    totalProjects: number;
    maxProjects: number;
    activeUsers: number;
    pendingInvites: number;
    seatsUsed: number;
    maxUsers: number;
  };
  razorpayConfigured: boolean;
}

export interface ClientRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  projectCount: number;
  contractTotal: number;
  invoicedTotal: number;
  paidTotal: number;
  outstandingBalance: number;
}

export interface ProjectRow {
  id: string;
  name: string;
  clientId: string | null;
  clientName: string;
  managerId: string | null;
  managerName: string;
  siteAddress: string;
  contractAmount: string;
  approvedBudget: string;
  startDate: string;
  expectedCompletionDate: string;
  status: ProjectStatus;
  completionPct: number;
  description: string | null;
  totalSpent: number;
  totalReceived: number;
  budgetUtilization: number;
}

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
}

export interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  clientGstin: string | null;
  clientAddress: string | null;
  clientPhone: string | null;
  projectId: string | null;
  projectName: string;
  issueDate: string;
  dueDate: string;
  lineItems: InvoiceLineItem[];
  subtotal: string;
  discountAmount: string;
  gstRate: string;
  gstAmount: string;
  totalAmount: string;
  status: string;
  paidAmount: number;
  balanceDue: number;
  notes: string | null;
  payments: Array<{
    id: string;
    amount: string;
    paymentMethod: PaymentMethod;
    paymentDate: string;
    reference: string | null;
  }>;
}
