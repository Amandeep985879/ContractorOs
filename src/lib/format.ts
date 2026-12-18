export function formatInr(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: Math.abs(num % 1) > 0.005 ? 2 : 0,
  }).format(num);
}

export function formatInrCompact(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  if (Math.abs(num) >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(2)} L`;
  return formatInr(num);
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayInput(): string {
  return new Date().toISOString().slice(0, 10);
}

export function roleLabel(role: string): string {
  switch (role) {
    case 'owner':
      return 'Owner / Admin';
    case 'project_manager':
      return 'Project Manager';
    case 'site_supervisor':
      return 'Site Supervisor';
    case 'accountant':
      return 'Accountant';
    default:
      return role;
  }
}

export function statusTextColor(status: string): string {
  switch (status) {
    case 'Active':
    case 'Paid':
    case 'Completed':
    case 'Present':
    case 'active':
    case 'captured':
      return 'text-emerald-700';
    case 'On Hold':
    case 'Partially Paid':
    case 'Half Day':
    case 'trialing':
    case 'In Progress':
    case 'Warning':
      return 'text-amber-700';
    case 'Delayed':
    case 'Overdue':
    case 'Absent':
    case 'past_due':
    case 'cancelled':
    case 'failed':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}
