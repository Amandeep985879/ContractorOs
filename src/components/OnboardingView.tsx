import { useState, type FormEvent } from 'react';
import { Building2, LogOut } from 'lucide-react';
import { authFetch, logOut } from '../lib/firebase.ts';

interface OnboardingViewProps {
  userEmail: string;
  defaultName: string;
  initialPlan: string;
  pendingInvite: { id: string; orgId: string; orgName: string; role: string } | null;
  onComplete: () => void;
}

export function OnboardingView({
  userEmail,
  defaultName,
  initialPlan,
  pendingInvite,
  onComplete,
}: OnboardingViewProps) {
  const [name, setName] = useState('');
  const [fullName, setFullName] = useState(defaultName);
  const [gstin, setGstin] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('COS');
  const [planCode, setPlanCode] = useState(initialPlan || 'professional');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await authFetch('/api/org/setup', {
        method: 'POST',
        body: JSON.stringify({
          name,
          fullName,
          gstin: gstin || null,
          phone: phone || null,
          city: city || null,
          state: stateName || null,
          invoicePrefix: invoicePrefix || 'COS',
          planCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create organization');
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setBusy(false);
    }
  }

  async function acceptInvite() {
    if (!pendingInvite) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/org/accept-invite', {
        method: 'POST',
        body: JSON.stringify({ inviteId: pendingInvite.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not accept invitation');
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-12">
      <div className="max-w-lg w-full mx-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Set up your business</h1>
              <p className="text-xs text-slate-500">{userEmail}</p>
            </div>
          </div>
          <button
            onClick={() => logOut()}
            className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>

        {pendingInvite && (
          <div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
            <p className="text-sm font-medium text-blue-950">
              You have an invitation to join {pendingInvite.orgName}
            </p>
            <p className="text-xs text-blue-800 mt-1">Role: {pendingInvite.role.replace('_', ' ')}</p>
            <button
              onClick={acceptInvite}
              disabled={busy}
              className="mt-3 px-4 py-2 text-xs font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              Accept invitation &amp; enter workspace
            </button>
          </div>
        )}

        {error && (
          <div className="mt-5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Your Full Name *</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Construction Firm / Business Name *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Sharma Civil & Infra Pvt Ltd"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="27AAECS1234F1Z5"
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Prefix</label>
              <input
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                maxLength={8}
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Pune"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
              <input
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="Maharashtra"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Start 14-day free trial plan
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { code: 'starter', label: 'Starter', sub: '₹499/mo' },
                { code: 'professional', label: 'Professional', sub: '₹1,499/mo' },
                { code: 'business', label: 'Business', sub: '₹2,999/mo' },
              ].map((p) => (
                <button
                  type="button"
                  key={p.code}
                  onClick={() => setPlanCode(p.code)}
                  className={`py-2.5 px-2 rounded-lg border text-center cursor-pointer transition-colors ${
                    planCode === p.code
                      ? 'border-blue-900 bg-blue-50 text-blue-950'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-semibold">{p.label}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5">{p.sub}</p>
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Creating workspace...' : 'Create Organization & Start Trial'}
          </button>
        </form>
      </div>
    </div>
  );
}
