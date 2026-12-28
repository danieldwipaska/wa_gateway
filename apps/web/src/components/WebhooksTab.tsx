import { FormEvent, useState } from 'react';
import { Plus, RotateCcw, Send, Trash2, Webhook } from 'lucide-react';
import {
  ALL_WEBHOOK_EVENTS,
  SessionSummary,
  WebhookDeliverySummary,
  WebhookEventType,
  WebhookSummary,
} from '@wa-gateway/shared';
import { apiFetch } from '../lib/api';

export default function WebhooksTab({
  webhooks,
  deliveries,
  sessions,
  onReload,
}: {
  webhooks: WebhookSummary[];
  deliveries: WebhookDeliverySummary[];
  sessions: SessionSummary[];
  onReload: () => void;
}) {
  const [name, setName] = useState('');
  const [sessionId, setSessionId] = useState('*');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEventType[]>([
    'message.inbound',
    'message.failed',
  ]);
  const [signingSecret, setSigningSecret] = useState('');

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ signingSecret: string }>('/admin/webhooks', {
      method: 'POST',
      body: JSON.stringify({ name, sessionId, url, events }),
    });
    setSigningSecret(res.signingSecret);
    setName('');
    setUrl('');
    onReload();
  };

  const toggleEvent = (ev: WebhookEventType) => {
    setEvents((prev) =>
      prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-white">Signed Webhooks</h2>
        <p className="text-xs text-slate-400">
          Deliver inbound WhatsApp messages and delivery receipts via BullMQ with HMAC-SHA256 signatures
        </p>
      </div>

      {signingSecret && (
        <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl p-4 space-y-1">
          <p className="text-xs font-semibold text-emerald-300">
            Webhook Signing Secret (verify via X-WA-Signature-256 header):
          </p>
          <code className="block px-3 py-2 rounded-xl bg-slate-950 text-emerald-300 font-mono text-xs break-all">
            {signingSecret}
          </code>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Name</label>
            <input
              required
              placeholder="e.g. Support Bot Inbound"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Session Scope</label>
            <select
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            >
              <option value="*">All Sessions (*)</option>
              {sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionId}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Target URL</label>
            <input
              required
              type="url"
              placeholder="https://your-app.com/webhooks/wa"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {ALL_WEBHOOK_EVENTS.map((ev) => (
            <button
              type="button"
              key={ev}
              onClick={() => toggleEvent(ev)}
              className={`px-3 py-1 rounded-full text-xs font-mono border cursor-pointer ${
                events.includes(ev)
                  ? 'bg-violet-500/20 border-violet-500/40 text-violet-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              {ev}
            </button>
          ))}
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Register Webhook
        </button>
      </form>

      {/* Registered Webhooks */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-4 py-3">Webhook</th>
              <th className="px-4 py-3">Session</th>
              <th className="px-4 py-3">Events</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {webhooks.map((w) => (
              <tr key={w._id}>
                <td className="px-4 py-3">
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <Webhook className="w-3.5 h-3.5 text-violet-400" />
                    {w.name}
                  </p>
                  <p className="font-mono text-[11px] text-slate-400">{w.url}</p>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300">{w.sessionId}</td>
                <td className="px-4 py-3 text-slate-400">{w.events.join(', ')}</td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button
                    onClick={async () => {
                      await apiFetch(`/admin/webhooks/${w._id}/test`, { method: 'POST' });
                      setTimeout(onReload, 800);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    Test
                  </button>
                  <button
                    onClick={async () => {
                      await apiFetch(`/admin/webhooks/${w._id}`, { method: 'DELETE' });
                      onReload();
                    }}
                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {webhooks.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                  No webhooks registered.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Recent Deliveries */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-white">
          Recent Webhook Deliveries
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-4 py-2.5">Event</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Latency</th>
              <th className="px-4 py-2.5">Time</th>
              <th className="px-4 py-2.5 text-right">Replay</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {deliveries.map((d) => (
              <tr key={d._id}>
                <td className="px-4 py-2.5 font-mono text-slate-200">{d.event}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      d.status === 'success'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {d.httpStatus ? `HTTP ${d.httpStatus}` : d.status}
                  </span>
                </td>
                <td className="px-4 py-2.5 font-mono text-slate-400">{d.durationMs}ms</td>
                <td className="px-4 py-2.5 text-slate-500">
                  {new Date(d.createdAt).toLocaleTimeString()}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    onClick={async () => {
                      await apiFetch(`/admin/webhooks/deliveries/${d._id}/replay`, {
                        method: 'POST',
                      });
                      setTimeout(onReload, 800);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Replay
                  </button>
                </td>
              </tr>
            ))}
            {deliveries.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No webhook deliveries recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
