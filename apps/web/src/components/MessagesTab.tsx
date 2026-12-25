import { useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { MessageSummary } from '@wa-gateway/shared';
import { apiFetch } from '../lib/api';

const MSG_STATUS_STYLE: Record<string, string> = {
  sent: 'bg-emerald-500/15 text-emerald-300',
  delivered: 'bg-emerald-500/20 text-emerald-200',
  read: 'bg-sky-500/20 text-sky-300',
  queued: 'bg-amber-500/15 text-amber-300',
  processing: 'bg-violet-500/15 text-violet-300',
  failed: 'bg-rose-500/15 text-rose-300',
  expired: 'bg-slate-800 text-slate-400',
};

export default function MessagesTab({
  messages,
  onReload,
}: {
  messages: MessageSummary[];
  onReload: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState('all');

  const filtered =
    statusFilter === 'all'
      ? messages
      : messages.filter((m) => m.status === statusFilter);

  const handleRetry = async (messageId: string) => {
    await apiFetch(`/admin/messages/${encodeURIComponent(messageId)}/retry`, {
      method: 'POST',
    });
    onReload();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Message Logs & DLQ</h2>
          <p className="text-xs text-slate-400">
            Inspect outbound/inbound traffic, priority lanes, and retry failed jobs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="queued">Queued</option>
            <option value="sent">Sent</option>
            <option value="delivered">Delivered</option>
            <option value="failed">Failed (DLQ)</option>
            <option value="expired">Expired (OTP)</option>
          </select>
          <button
            onClick={onReload}
            className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="px-4 py-3">Message ID</th>
              <th className="px-4 py-3">Session / Lane</th>
              <th className="px-4 py-3">Recipient / Sender</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Error / Detail</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filtered.map((m) => (
              <tr key={m.messageId}>
                <td className="px-4 py-3 font-mono text-slate-200">{m.messageId}</td>
                <td className="px-4 py-3">
                  <span className="font-mono text-white">{m.sessionId}</span>
                  <span className="ml-2 px-2 py-0.5 rounded-full bg-slate-800 text-[10px] text-slate-300 uppercase">
                    {m.lane}
                  </span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300">
                  {m.direction === 'inbound' ? `← ${m.from}` : `→ ${m.to}`}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      MSG_STATUS_STYLE[m.status] || 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {m.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-400 max-w-xs truncate">
                  {m.error || (m.payload?.text as string) || m.type}
                </td>
                <td className="px-4 py-3 text-right">
                  {(m.status === 'failed' || m.status === 'expired') && (
                    <button
                      onClick={() => handleRetry(m.messageId)}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No messages match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
