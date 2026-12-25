import { FormEvent, useState } from 'react';
import { ExternalLink, Send, Terminal } from 'lucide-react';
import { MessageLane, MessageType, SessionSummary } from '@wa-gateway/shared';
import { API_BASE_URL, apiFetch } from '../lib/api';

export default function PlaygroundTab({
  sessions,
  onSent,
}: {
  sessions: SessionSummary[];
  onSent: () => void;
}) {
  const [sessionId, setSessionId] = useState(sessions[0]?.sessionId || '');
  const [to, setTo] = useState('6281234567890');
  const [lane, setLane] = useState<MessageLane>('transactional');
  const [type, setType] = useState<MessageType>('text');
  const [text, setText] = useState('Hello from WA Gateway! Your OTP is 482910.');
  const [mediaUrl, setMediaUrl] = useState('');
  const [filename, setFilename] = useState('receipt.pdf');
  const [result, setResult] = useState<string>('');
  const [sending, setSending] = useState(false);

  const activeSessionId = sessionId || sessions[0]?.sessionId || 'your-session-id';

  const samplePayload = {
    sessionId: activeSessionId,
    to,
    type,
    lane,
    ...(type === 'text' ? { text } : {}),
    ...(type === 'image' || type === 'document'
      ? { mediaUrl, caption: text, ...(type === 'document' ? { filename } : {}) }
      : {}),
  };

  const curlSnippet = `curl -X POST "${API_BASE_URL}/v1/messages" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: wag_live_your_api_key" \\
  -H "Idempotency-Key: order-1001-receipt" \\
  -d '${JSON.stringify(samplePayload, null, 2)}'`;

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setResult('');
    try {
      const data = await apiFetch('/admin/messages/test-send', {
        method: 'POST',
        body: JSON.stringify(samplePayload),
      });
      setResult(JSON.stringify(data, null, 2));
      onSent();
    } catch (err) {
      setResult(err instanceof Error ? err.message : 'Failed to enqueue');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">API Playground</h2>
          <p className="text-xs text-slate-400">
            Test sending messages through BullMQ and copy ready-to-use cURL snippets
          </p>
        </div>
        <a
          href={`${API_BASE_URL}/docs`}
          target="_blank"
          rel="noreferrer"
          className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-emerald-400 inline-flex items-center gap-1.5"
        >
          Open Swagger API Docs
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleSend}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Session</label>
              <select
                value={activeSessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                {sessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {s.name} ({s.sessionId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Recipient Phone</label>
              <input
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Priority Lane</label>
              <select
                value={lane}
                onChange={(e) => setLane(e.target.value as MessageLane)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                <option value="otp">OTP (Priority 1 + TTL)</option>
                <option value="transactional">Transactional (Priority 5)</option>
                <option value="broadcast">Broadcast (Priority 10)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as MessageType)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                <option value="text">Text</option>
                <option value="image">Image (URL)</option>
                <option value="document">Document / PDF (URL)</option>
              </select>
            </div>
          </div>

          {(type === 'image' || type === 'document') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Media URL</label>
                <input
                  required
                  type="url"
                  placeholder="https://example.com/receipt.pdf"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              {type === 'document' && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Filename</label>
                  <input
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {type === 'text' ? 'Message Body' : 'Caption'}
            </label>
            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
            />
          </div>

          <button
            type="submit"
            disabled={sending || sessions.length === 0}
            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? 'Enqueuing...' : 'Enqueue Test Message'}
          </button>

          {result && (
            <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-emerald-300 overflow-x-auto">
              {result}
            </pre>
          )}
        </form>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Terminal className="w-4 h-4 text-emerald-400" />
            Generated cURL Example
          </div>
          <pre className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-200 overflow-x-auto leading-5">
            {curlSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
