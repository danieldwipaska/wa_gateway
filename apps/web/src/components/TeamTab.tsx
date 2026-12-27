import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminRole,
  AdminUserSummary,
  AuthSettingsSummary,
} from '@wa-gateway/shared';
import { apiFetch } from '../lib/api';

interface TeamTabProps {
  currentUserId?: string;
}

export default function TeamTab({ currentUserId }: TeamTabProps) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [settings, setSettings] = useState<AuthSettingsSummary>({
    allowedEmailDomains: [],
    defaultDomainRole: 'operator',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [githubUsername, setGithubUsername] = useState('');
  const [role, setRole] = useState<AdminRole>('operator');
  const [submitting, setSubmitting] = useState(false);

  const [newDomain, setNewDomain] = useState('');
  const [savingDomains, setSavingDomains] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [usersData, settingsData] = await Promise.all([
        apiFetch<AdminUserSummary[]>('/admin/auth/users'),
        apiFetch<AuthSettingsSummary>('/admin/auth/settings'),
      ]);
      setUsers(usersData);
      setSettings(settingsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/admin/auth/users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          name: name.trim() || undefined,
          githubUsername: githubUsername.trim() || undefined,
          role,
        }),
      });
      setEmail('');
      setName('');
      setGithubUsername('');
      setRole('operator');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add developer');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdate = async (
    id: string,
    patch: { role?: AdminRole; isActive?: boolean },
  ) => {
    setError('');
    try {
      await apiFetch(`/admin/auth/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    }
  };

  const handleRemove = async (id: string, userEmail: string) => {
    if (!confirm(`Remove developer "${userEmail}" from WA Gateway?`)) return;
    setError('');
    try {
      await apiFetch(`/admin/auth/users/${id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove user');
    }
  };

  const handleAddDomain = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newDomain.trim().toLowerCase().replace(/^@+/, '');
    if (!cleaned) return;
    setSavingDomains(true);
    setError('');
    try {
      const updated = await apiFetch<AuthSettingsSummary>(
        '/admin/auth/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            allowedEmailDomains: [...settings.allowedEmailDomains, cleaned],
          }),
        },
      );
      setSettings(updated);
      setNewDomain('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add domain');
    } finally {
      setSavingDomains(false);
    }
  };

  const handleRemoveDomain = async (domain: string) => {
    setSavingDomains(true);
    setError('');
    try {
      const updated = await apiFetch<AuthSettingsSummary>(
        '/admin/auth/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            allowedEmailDomains: settings.allowedEmailDomains.filter(
              (d) => d !== domain,
            ),
          }),
        },
      );
      setSettings(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove domain');
    } finally {
      setSavingDomains(false);
    }
  };

  const handleDefaultDomainRole = async (defaultDomainRole: AdminRole) => {
    setSavingDomains(true);
    setError('');
    try {
      const updated = await apiFetch<AuthSettingsSummary>(
        '/admin/auth/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({ defaultDomainRole }),
        },
      );
      setSettings(updated);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update default role',
      );
    } finally {
      setSavingDomains(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-400" />
            Developer Team &amp; Access
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Authorize individual colleagues or company email domains for GitHub/Google OAuth sign-in, manage roles, or revoke access immediately.
          </p>
        </div>
        <button
          onClick={() => void loadAll()}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* Invite / Pre-authorize Form */}
      <form
        onSubmit={handleInvite}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
      >
        <h3 className="text-sm font-semibold text-white">
          Authorize New Developer
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="email"
            required
            placeholder="colleague@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <input
            type="text"
            placeholder="Display Name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <input
            type="text"
            placeholder="GitHub username (optional)"
            value={githubUsername}
            onChange={(e) => setGithubUsername(e.target.value)}
            className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <div className="flex gap-2">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminRole)}
              className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
            >
              <option value="operator">operator</option>
              <option value="super_admin">super_admin</option>
            </select>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </div>
      </form>

      {/* Allowed Email Domains */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-400" />
              Allowed Email Domains
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Anyone signing in with a verified email on these domains is automatically provisioned.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">Default role:</span>
            <select
              value={settings.defaultDomainRole}
              disabled={savingDomains}
              onChange={(e) =>
                void handleDefaultDomainRole(e.target.value as AdminRole)
              }
              className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="operator">operator</option>
              <option value="super_admin">super_admin</option>
            </select>
          </div>
        </div>

        <form onSubmit={handleAddDomain} className="flex gap-2">
          <input
            type="text"
            placeholder="mycompany.com"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            className="flex-1 max-w-sm px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={savingDomains || !newDomain.trim()}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Domain
          </button>
        </form>

        {settings.allowedEmailDomains.length === 0 ? (
          <p className="text-xs text-slate-500">
            No domains configured. Only explicitly authorized developers above (and{' '}
            <code className="text-slate-300">OAUTH_SUPER_ADMIN_EMAILS</code>) can sign in.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {settings.allowedEmailDomains.map((domain) => (
              <span
                key={domain}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-medium"
              >
                @{domain}
                <button
                  type="button"
                  disabled={savingDomains}
                  onClick={() => void handleRemoveDomain(domain)}
                  className="hover:text-rose-300 cursor-pointer"
                  title={`Remove ${domain}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Users Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <th className="py-3 px-4">Developer</th>
              <th className="py-3 px-4">Provider</th>
              <th className="py-3 px-4">Role</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Last Login</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {users.map((u) => {
              const isSelf = u.id === currentUserId;
              return (
                <tr key={u.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      {u.avatarUrl ? (
                        <img
                          src={u.avatarUrl}
                          alt={u.name}
                          className="w-7 h-7 rounded-full border border-slate-700"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[11px] font-bold text-slate-300">
                          {u.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <p className="font-semibold text-white">
                          {u.name}
                          {isSelf && (
                            <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                              you
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {u.email}
                          {u.githubUsername ? ` (@${u.githubUsername})` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-300 capitalize">
                    {u.oauthProvider || (
                      <span className="text-slate-500">Invited</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={u.role}
                      disabled={isSelf}
                      onChange={(e) =>
                        void handleUpdate(u.id, {
                          role: e.target.value as AdminRole,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 disabled:opacity-50"
                    >
                      <option value="operator">operator</option>
                      <option value="super_admin">super_admin</option>
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    {u.isActive ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" /> Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-rose-500/15 text-rose-300">
                        <Shield className="w-3 h-3" /> Disabled
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-400">
                    {u.lastLoginAt
                      ? new Date(u.lastLoginAt).toLocaleString()
                      : 'Never'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        disabled={isSelf}
                        onClick={() =>
                          void handleUpdate(u.id, { isActive: !u.isActive })
                        }
                        title={u.isActive ? 'Deactivate' : 'Activate'}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-amber-300 disabled:opacity-30 cursor-pointer"
                      >
                        {u.isActive ? (
                          <UserX className="w-4 h-4" />
                        ) : (
                          <UserCheck className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        disabled={isSelf}
                        onClick={() => void handleRemove(u.id, u.email)}
                        title="Delete user"
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
