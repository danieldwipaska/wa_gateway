import { FormEvent, useState } from 'react';
import {
  Cloud,
  KeyRound,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
} from 'lucide-react';
import { SessionEngine, SessionSummary } from '@wa-gateway/shared';
import { apiFetch } from '../lib/api';

const STATUS_BADGE: Record<string, string> = {
  connected: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  qr_ready: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  pairing_code: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  initializing: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  disconnected: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  error: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  stopped: 'bg-slate-800 text-slate-400 border-slate-700',
};

export default function SessionsTab({
  sessions,
  onReload,
}: {
  sessions: SessionSummary[];
  onReload: () => void;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [name, setName] = useState('');
  const [engine, setEngine] = useState<SessionEngine>('baileys');
  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState('');
  const [metaWabaId, setMetaWabaId] = useState('');
  const [metaAccessToken, setMetaAccessToken] = useState('');
  const [maxPerMin, setMaxPerMin] = useState(20);
  const [otpTtl, setOtpTtl] = useState(120);
  const [pairingInputs, setPairingInputs] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string>('');
  const [busyId, setBusyId] = useState<string>('');

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiFetch('/admin/sessions', {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          name,
          engine,
          metaPhoneNumberId: engine === 'meta_cloud' ? metaPhoneNumberId : undefined,
          metaWabaId: engine === 'meta_cloud' ? metaWabaId : undefined,
          metaAccessToken: engine === 'meta_cloud' ? metaAccessToken : undefined,
          antiBan: {
            maxMessagesPerMinute: maxPerMin,
            otpTtlSeconds: otpTtl,
          },
        }),
      });
      setSessionId('');
      setName('');
      setMetaPhoneNumberId('');
      setMetaWabaId('');
      setMetaAccessToken('');
      setShowCreate(false);
      onReload();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create session');
    }
  };

  const runAction = async (id: string, action: string, body?: object) => {
    setBusyId(id);
    setFeedback('');
    try {
      const res = await apiFetch<Record<string, unknown>>(
        `/admin/sessions/${encodeURIComponent(id)}/${action}`,
        {
          method: 'POST',
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      if (action === 'test-meta') {
        setFeedback(`Meta Cloud Connected: ${res.verifiedName || res.displayPhoneNumber || 'OK'}`);
      }
      onReload();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : `Action ${action} failed`);
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(`Delete session "${id}" and clear its auth state?`)) return;
    setBusyId(id);
    try {
      await apiFetch(`/admin/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      onReload();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">WhatsApp Sessions</h2>
          <p className="text-xs text-slate-400">
            Manage Baileys (QR / Pairing Code) and Official Meta Cloud API sessions
          </p>
        </div>
        <button
          onClick={() => setShowCreate((v) => !v)}
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Session
        </button>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-xl bg-slate-900 border border-amber-500/40 text-amber-200 text-xs">
          {feedback}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-white">Create WhatsApp Session</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Session ID</label>
              <input
                required
                placeholder="e.g. bahari-receipts or otp-prod"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Display Name</label>
              <input
                required
                placeholder="e.g. Bahari Receipt Bot"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Provider Engine</label>
              <select
                value={engine}
                onChange={(e) => setEngine(e.target.value as SessionEngine)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                <option value="baileys">Baileys (WhatsApp Personal / Business QR)</option>
                <option value="meta_cloud">Meta Official WhatsApp Cloud API</option>
              </select>
            </div>
          </div>

          {engine === 'meta_cloud' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Meta Phone Number ID</label>
                <input
                  required
                  placeholder="104829104829104"
                  value={metaPhoneNumberId}
                  onChange={(e) => setMetaPhoneNumberId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">WABA ID (optional)</label>
                <input
                  placeholder="102938475610293"
                  value={metaWabaId}
                  onChange={(e) => setMetaWabaId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Permanent Access Token (AES-256 Encrypted)</label>
                <input
                  required
                  type="password"
                  placeholder="EAAG..."
                  value={metaAccessToken}
                  onChange={(e) => setMetaAccessToken(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Anti-Ban Rate Limit (max msg / minute)
              </label>
              <input
                type="number"
                min={1}
                max={300}
                value={maxPerMin}
                onChange={(e) => setMaxPerMin(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                OTP Lane TTL (seconds before auto-expire)
              </label>
              <input
                type="number"
                min={30}
                max={600}
                value={otpTtl}
                onChange={(e) => setOtpTtl(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Save Session
            </button>
          </div>
        </form>
      )}

      {sessions.length === 0 ? (
        <div className="bg-slate-900 border border-dashed border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <QrCode className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">No WhatsApp sessions yet</p>
          <p className="text-xs text-slate-500">
            Click &ldquo;New Session&rdquo; to add a Baileys QR session or an Official Meta Cloud API number.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {sessions.map((s) => (
            <div
              key={s.sessionId}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-emerald-400">
                    {s.engine === 'meta_cloud' ? (
                      <Cloud className="w-5 h-5 text-sky-400" />
                    ) : (
                      <Smartphone className="w-5 h-5 text-emerald-400" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">{s.name}</h3>
                    <p className="text-xs font-mono text-slate-400">
                      {s.sessionId} · {s.engine === 'meta_cloud' ? 'Meta Cloud API' : 'Baileys WS'}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    STATUS_BADGE[s.status] || STATUS_BADGE.stopped
                  }`}
                >
                  {s.status}
                </span>
              </div>

              {s.phoneNumber && (
                <p className="text-xs text-emerald-300 font-mono">
                  Linked Phone: +{s.phoneNumber}
                </p>
              )}

              {s.lastError && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-300">
                  {s.lastError}
                </div>
              )}

              {/* Live Baileys QR Code Display */}
              {s.engine === 'baileys' && s.qrCodeDataUrl && (
                <div className="bg-white rounded-2xl p-4 flex flex-col items-center gap-2">
                  <img
                    src={s.qrCodeDataUrl}
                    alt={`QR Code for ${s.sessionId}`}
                    className="w-52 h-52"
                  />
                  <p className="text-xs font-semibold text-slate-800">
                    Scan with WhatsApp → Linked Devices
                  </p>
                </div>
              )}

              {/* Live 8-Digit Pairing Code */}
              {s.engine === 'baileys' && s.pairingCode && (
                <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-3 text-center">
                  <p className="text-[11px] text-sky-300 mb-1">
                    Enter this code in WhatsApp → Link with Phone Number:
                  </p>
                  <p className="text-xl font-bold font-mono tracking-widest text-white">
                    {s.pairingCode}
                  </p>
                </div>
              )}

              {/* Pairing Code Request Form (when Baileys is not connected) */}
              {s.engine === 'baileys' && s.status !== 'connected' && (
                <div className="flex gap-2">
                  <input
                    placeholder="Phone for Pairing Code (e.g. 628123456789)"
                    value={pairingInputs[s.sessionId] || ''}
                    onChange={(e) =>
                      setPairingInputs((prev) => ({
                        ...prev,
                        [s.sessionId]: e.target.value,
                      }))
                    }
                    className="flex-1 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
                  />
                  <button
                    disabled={busyId === s.sessionId || !pairingInputs[s.sessionId]}
                    onClick={() =>
                      runAction(s.sessionId, 'pairing-code', {
                        phoneNumber: pairingInputs[s.sessionId],
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Pair Code
                  </button>
                </div>
              )}

              {/* Stats & Anti-Ban Summary */}
              <div className="grid grid-cols-3 gap-2 text-center bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-[11px]">
                <div>
                  <p className="text-slate-500">Sent</p>
                  <p className="font-bold text-white font-mono">{s.stats.sentCount}</p>
                </div>
                <div>
                  <p className="text-slate-500">Inbound</p>
                  <p className="font-bold text-emerald-400 font-mono">{s.stats.inboundCount}</p>
                </div>
                <div>
                  <p className="text-slate-500">Rate Limit</p>
                  <p className="font-bold text-slate-200 font-mono">
                    {s.antiBan.maxMessagesPerMinute}/min
                  </p>
                </div>
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {s.engine === 'baileys' ? (
                  <>
                    <button
                      disabled={busyId === s.sessionId}
                      onClick={() => runAction(s.sessionId, 'start')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start / QR
                    </button>
                    <button
                      disabled={busyId === s.sessionId}
                      onClick={() => runAction(s.sessionId, 'stop')}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop
                    </button>
                    <button
                      disabled={busyId === s.sessionId}
                      onClick={() => runAction(s.sessionId, 'reset-auth')}
                      className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Auth
                    </button>
                  </>
                ) : (
                  <button
                    disabled={busyId === s.sessionId}
                    onClick={() => runAction(s.sessionId, 'test-meta')}
                    className="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Test Meta Cloud
                  </button>
                )}

                <button
                  disabled={busyId === s.sessionId}
                  onClick={() => handleDelete(s.sessionId)}
                  className="ml-auto px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
