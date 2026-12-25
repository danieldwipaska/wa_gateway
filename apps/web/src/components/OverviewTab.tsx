import { Activity, CheckCircle2, Database, Layers, Radio, RefreshCw, Server, XCircle } from 'lucide-react';
import { OverviewStats } from '@wa-gateway/shared';

export default function OverviewTab({
  stats,
  loading,
  onRefresh,
}: {
  stats: OverviewStats | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  if (!stats) {
    return (
      <div className="p-8 text-center text-slate-400 text-sm">
        {loading ? 'Loading telemetry...' : 'Unable to load overview stats.'}
      </div>
    );
  }

  const formatUptime = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h}h ${m}m ${sec % 60}s`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white">Gateway Overview</h2>
          <p className="text-xs text-slate-400">
            Live session connectivity, BullMQ queues, and message throughput
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Connected Sessions</span>
            <Radio className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white">
            {stats.sessions.connected}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {stats.sessions.total}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {stats.sessions.qrReady} awaiting QR/Pairing · {stats.sessions.disconnected} offline
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Sent Today</span>
            <CheckCircle2 className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold text-white">{stats.messages.sent}</div>
          <p className="text-[11px] text-slate-500 mt-1">
            Total today: {stats.messages.totalToday} · Queued: {stats.messages.queued}
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Failed / Expired Today</span>
            <XCircle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-bold text-white">
            {stats.messages.failed + stats.messages.expired}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {stats.messages.failed} failed · {stats.messages.expired} OTP expired
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>API Uptime</span>
            <Server className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-2xl font-bold text-white font-mono">
            {formatUptime(stats.infra.uptimeSeconds)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            NestJS + BullMQ Worker
          </p>
        </div>
      </div>

      {/* Queues & Infra */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Layers className="w-4 h-4 text-emerald-400" />
            BullMQ Queue Telemetry
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
              <p className="font-semibold text-slate-200">wa-outbound</p>
              <p className="text-slate-400">Waiting: <span className="text-white font-mono">{stats.queues.outbound.waiting}</span></p>
              <p className="text-slate-400">Active: <span className="text-emerald-400 font-mono">{stats.queues.outbound.active}</span></p>
              <p className="text-slate-400">Delayed: <span className="text-amber-400 font-mono">{stats.queues.outbound.delayed}</span></p>
              <p className="text-slate-400">Failed (DLQ): <span className="text-rose-400 font-mono">{stats.queues.outbound.failed}</span></p>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
              <p className="font-semibold text-slate-200">wa-webhooks</p>
              <p className="text-slate-400">Waiting: <span className="text-white font-mono">{stats.queues.webhooks.waiting}</span></p>
              <p className="text-slate-400">Active: <span className="text-emerald-400 font-mono">{stats.queues.webhooks.active}</span></p>
              <p className="text-slate-400">Delayed: <span className="text-amber-400 font-mono">{stats.queues.webhooks.delayed}</span></p>
              <p className="text-slate-400">Failed: <span className="text-rose-400 font-mono">{stats.queues.webhooks.failed}</span></p>
            </div>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Activity className="w-4 h-4 text-sky-400" />
            Infrastructure Health
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-800">
              <span className="flex items-center gap-2 text-slate-300">
                <Database className="w-4 h-4 text-emerald-400" />
                MongoDB / Atlas
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full font-semibold ${
                  stats.infra.mongodb === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {stats.infra.mongodb}
              </span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-800">
              <span className="flex items-center gap-2 text-slate-300">
                <Layers className="w-4 h-4 text-rose-400" />
                Redis (BullMQ)
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full font-semibold ${
                  stats.infra.redis === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {stats.infra.redis}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
