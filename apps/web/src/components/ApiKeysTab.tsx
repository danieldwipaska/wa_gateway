import { FormEvent, useState } from 'react';
import { Check, Copy, Key, Plus, Trash2 } from 'lucide-react';
import {
  ALL_API_KEY_SCOPES,
  ApiKeyScope,
  ApiKeySummary,
  SessionSummary,
} from '@wa-gateway/shared';
import { apiFetch } from '../lib/api';

export default function ApiKeysTab({
  apiKeys,
  sessions,
  onReload,
}: {
  apiKeys: ApiKeySummary[];
  sessions: SessionSummary[];
  onReload: () => void;
}) {
  const [name, setName] = useState('');
  const [selectedSessions, setSelectedSessions] = useState<string[]>([]);
  const [scopes, setScopes] = useState<ApiKeyScope[]>([
    'messages:send',
    'messages:read',
    'sessions:read',
  ]);
  const [rateLimit, setRateLimit] = useState(60);
  const [newPlainKey, setNewPlainKey] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ plainKey: string }>('/admin/api-keys', {
      method: 'POST',
      body: JSON.stringify({
        name,
        allowedSessionIds: selectedSessions,
        scopes,
        rateLimitPerMinute: rateLimit,
      }),
    });
    setNewPlainKey(res.plainKey);
    setName('');
    setSelectedSessions([]);
    onReload();
  };

  const toggleScope = (s: ApiKeyScope) => {
    setScopes((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
    );
  };

  const toggleSession = (id: string) => {
    setSelectedSessions((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(newPlainKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-white">Scoped API Keys</h2>
        <p className="text-xs text-slate-400">
          Issue isolated SHA-256 hashed API keys per client project (e.g. order-service, support-bot, otp-auth)
        </p>
      </div>

      {newPlainKey && (
        <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl p-4 space-y-2">
          <p className="text-xs font-semibold text-emerald-300">
            Copy your API key now — it will never be shown again:
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-xl bg-slate-950 text-emerald-300 font-mono text-xs break-all">
              {newPlainKey}
            </code>
            <button
              onClick={handleCopy}
              className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Client / Project Name</label>
            <input
              required
              placeholder="e.g. order-service-prod"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Rate Limit (req / min)</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={rateLimit}
              onChange={(e) => setRateLimit(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1.5">
            Allowed Sessions (leave empty to allow all sessions)
          </label>
          <div className="flex flex-wrap gap-2">
            {sessions.map((s) => (
              <button
                type="button"
                key={s.sessionId}
                onClick={() => toggleSession(s.sessionId)}
                className={`px-3 py-1 rounded-full text-xs border cursor-pointer ${
                  selectedSessions.includes(s.sessionId)
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                {s.sessionId}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1.5">Scopes</label>
          <div className="flex flex-wrap gap-2">
            {ALL_API_KEY_SCOPES.map((sc) => (
              <button
                type="button"
                key={sc}
                onClick={() => toggleScope(sc)}
                className={`px-3 py-1 rounded-full text-xs font-mono border cursor-pointer ${
                  scopes.includes(sc)
                    ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                {sc}
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Generate API Key
        </button>
      </form>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Prefix</th>
              <th className="px-4 py-3">Allowed Sessions</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {apiKeys.map((k) => (
              <tr key={k._id}>
                <td className="px-4 py-3 font-semibold text-white flex items-center gap-2">
                  <Key className="w-3.5 h-3.5 text-emerald-400" />
                  {k.name}
                </td>
                <td className="px-4 py-3 font-mono text-slate-300">{k.prefix}...</td>
                <td className="px-4 py-3 text-slate-400">
                  {k.allowedSessionIds.length ? k.allowedSessionIds.join(', ') : 'All Sessions'}
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={async () => {
                      await apiFetch(`/admin/api-keys/${k._id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isActive: !k.isActive }),
                      });
                      onReload();
                    }}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                      k.isActive
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {k.isActive ? 'Active' : 'Revoked'}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={async () => {
                      await apiFetch(`/admin/api-keys/${k._id}`, { method: 'DELETE' });
                      onReload();
                    }}
                    className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {apiKeys.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No API keys created yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
