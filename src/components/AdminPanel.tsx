import { useEffect, useState } from 'react';
import { Pause, Play, RefreshCw, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { LIMITS, type AdminGrant, type PublishedPlan, type UserProfile } from '../types';
import {
  deletePublishedPlan,
  grantAdminRole,
  listAdminGrants,
  listAllPublishedPlans,
  listAllUsers,
  revokeAdminRole,
  togglePublishedPlanActive,
} from '../lib/firestoreService';

interface AdminPanelProps {
  currentUserId: string;
  notify: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export function AdminPanel({ currentUserId, notify }: AdminPanelProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [plans, setPlans] = useState<PublishedPlan[]>([]);
  const [admins, setAdmins] = useState<AdminGrant[]>([]);
  const [loading, setLoading] = useState(true);
  const [targetUid, setTargetUid] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [granting, setGranting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [u, p, a] = await Promise.all([
        listAllUsers(),
        listAllPublishedPlans(),
        listAdminGrants(),
      ]);
      setUsers(u);
      setPlans(p);
      setAdmins(a);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to load admin console data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleTogglePlan = async (shareCode: string, nextActive: boolean) => {
    try {
      await togglePublishedPlanActive(shareCode, nextActive);
      setPlans((prev) => prev.map((p) => (p.shareCode === shareCode ? { ...p, isActive: nextActive } : p)));
      notify(nextActive ? `Resumed plan ${shareCode}.` : `Paused plan ${shareCode}.`);
    } catch {
      notify('Could not update plan status.', 'err');
    }
  };

  const handleDeletePlan = async (shareCode: string) => {
    try {
      await deletePublishedPlan(shareCode);
      setPlans((prev) => prev.filter((p) => p.shareCode !== shareCode));
      notify(`Deleted published plan ${shareCode}.`);
    } catch {
      notify('Could not delete published plan.', 'err');
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = targetUid.trim();
    const email = targetEmail.trim();
    if (!uid || !LIMITS.ID_PATTERN.test(uid)) {
      notify('Enter a valid Firebase user UID.', 'warn');
      return;
    }
    if (!email) {
      notify('Enter the user email address.', 'warn');
      return;
    }
    setGranting(true);
    try {
      await grantAdminRole(currentUserId, uid, email);
      setTargetUid('');
      setTargetEmail('');
      await loadAll();
      notify(`Granted admin role to ${email}.`);
    } catch {
      notify('Could not grant admin role.', 'err');
    } finally {
      setGranting(false);
    }
  };

  const handleRevokeAdmin = async (uid: string) => {
    try {
      await revokeAdminRole(uid);
      setAdmins((prev) => prev.filter((a) => a.uid !== uid));
      notify('Revoked admin role.');
    } catch {
      notify('Could not revoke admin role.', 'err');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Role-Based Access <span aria-hidden="true">·</span> Admin Console
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Staff, Plans &amp; Admin Access
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className="w-4 h-4" />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 text-sm text-red-900 bg-red-50 border border-red-200 rounded-lg">
          {errorMsg}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-3 gap-6 bg-white border border-slate-200 rounded-lg px-6 py-5">
        <div>
          <p className="text-xs font-medium text-slate-500">Staff Accounts</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">{users.length}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Published Plans</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">{plans.length}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Admin Grants</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">{admins.length}</p>
        </div>
      </div>

      {/* Published Plans Moderation */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">All Published Student Links</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Admins can pause, resume, or remove any published seating link across the institution.
        </p>
        <div className="mt-4 overflow-x-auto">
          {loading ? (
            <p className="py-6 text-sm text-slate-500">Loading published plans...</p>
          ) : plans.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">No published plans found yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="py-2 pr-4">Share Code</th>
                  <th className="py-2 pr-4">Exam Title</th>
                  <th className="py-2 pr-4">Date / Session</th>
                  <th className="py-2 pr-4 text-right">Seats</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {plans.map((p) => (
                  <tr key={p.shareCode}>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900">{p.shareCode}</td>
                    <td className="py-2.5 pr-4 text-slate-700">{p.title}</td>
                    <td className="py-2.5 pr-4 text-xs text-slate-500 font-mono">
                      {p.date} · {p.sessionType}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{p.entries.length}</td>
                    <td className="py-2.5 pr-4 text-xs font-medium">
                      <span className={p.isActive ? 'text-emerald-700' : 'text-amber-700'}>
                        {p.isActive ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleTogglePlan(p.shareCode, !p.isActive)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50 mr-1.5"
                      >
                        {p.isActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {p.isActive ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePlan(p.shareCode)}
                        className="p-1.5 text-slate-400 hover:text-red-700 align-middle"
                        aria-label={`Delete ${p.shareCode}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Registered Staff Directory */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">Registered Staff Accounts</h2>
        <div className="mt-4 overflow-x-auto">
          {users.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">No staff accounts found.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">User UID</th>
                  <th className="py-2 text-right">Quick Fill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{u.displayName}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{u.email}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-500">{u.uid}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setTargetUid(u.uid);
                          setTargetEmail(u.email);
                        }}
                        className="text-xs font-medium text-blue-800 hover:underline whitespace-nowrap"
                      >
                        Select for Admin
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Admin Role Grants */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-800" />
            Admin Role Grants
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Admin privileges are stored in the locked <span className="font-mono">/admins</span> collection and can only be modified by existing verified admins.
          </p>
        </div>

        <form onSubmit={(e) => void handleGrantAdmin(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <label className="sm:col-span-5">
            <span className="text-xs font-medium text-slate-600">Target User UID</span>
            <input
              type="text"
              required
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              placeholder="Paste UID from Staff list above"
              className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
            />
          </label>
          <label className="sm:col-span-4">
            <span className="text-xs font-medium text-slate-600">Target Email</span>
            <input
              type="email"
              required
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="staff@college.edu"
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </label>
          <button
            type="submit"
            disabled={granting}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            {granting ? 'Granting...' : 'Grant Admin'}
          </button>
        </form>

        <div className="divide-y divide-slate-100">
          {admins.length === 0 ? (
            <p className="py-3 text-xs text-slate-500">
              No extra admin grants yet. Project owner emails remain active via verified token rules.
            </p>
          ) : (
            admins.map((a) => (
              <div key={a.uid} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{a.email}</p>
                  <p className="text-xs font-mono text-slate-500">{a.uid}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeAdmin(a.uid)}
                  className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap"
                >
                  Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
