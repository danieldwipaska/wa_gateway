import { useCallback, useEffect, useState } from 'react';
import {
  Key,
  LayoutDashboard,
  LogOut,
  MessageSquareCode,
  MessagesSquare,
  Smartphone,
  Terminal,
  Users,
  Webhook,
} from 'lucide-react';
import {
  AdminUserSummary,
  ApiKeySummary,
  MessageSummary,
  OverviewStats,
  SessionSummary,
  WebhookDeliverySummary,
  WebhookSummary,
} from '@wa-gateway/shared';
import { apiFetch, createGatewaySocket, getToken, setToken } from './lib/api';
import LoginView from './components/LoginView';
import OverviewTab from './components/OverviewTab';
import SessionsTab from './components/SessionsTab';
import ApiKeysTab from './components/ApiKeysTab';
import WebhooksTab from './components/WebhooksTab';
import MessagesTab from './components/MessagesTab';
import PlaygroundTab from './components/PlaygroundTab';
import TeamTab from './components/TeamTab';

type TabId =
  | 'overview'
  | 'sessions'
  | 'api-keys'
  | 'webhooks'
  | 'messages'
  | 'playground'
  | 'team';

export default function App() {
  const [user, setUser] = useState<AdminUserSummary | null>(null);
  const [authError, setAuthError] = useState('');
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('overview');

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeySummary[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookSummary[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliverySummary[]>([]);
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, sess, keys, hooks, deliv, msgs] = await Promise.all([
        apiFetch<OverviewStats>('/admin/overview'),
        apiFetch<SessionSummary[]>('/admin/sessions'),
        apiFetch<ApiKeySummary[]>('/admin/api-keys'),
        apiFetch<WebhookSummary[]>('/admin/webhooks'),
        apiFetch<WebhookDeliverySummary[]>('/admin/webhooks/deliveries?limit=30'),
        apiFetch<MessageSummary[]>('/admin/messages?limit=50'),
      ]);
      setOverview(ov);
      setSessions(sess);
      setApiKeys(keys);
      setWebhooks(hooks);
      setDeliveries(deliv);
      setMessages(msgs);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthCode = params.get('oauth_code');
    const oauthError = params.get('oauth_error');

    if (oauthCode || oauthError) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    if (oauthError) {
      setAuthError(oauthError);
      setAuthChecked(true);
      return;
    }

    if (oauthCode) {
      apiFetch<{ accessToken: string; user: AdminUserSummary }>(
        '/admin/auth/oauth/exchange',
        {
          method: 'POST',
          body: JSON.stringify({ code: oauthCode }),
        },
      )
        .then((res) => {
          setToken(res.accessToken);
          setUser(res.user);
        })
        .catch((err) => {
          setToken(null);
          setAuthError(
            err instanceof Error ? err.message : 'OAuth login failed',
          );
        })
        .finally(() => setAuthChecked(true));
      return;
    }

    const token = getToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    apiFetch<{ user: AdminUserSummary }>('/admin/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setToken(null))
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadAll();

    const socket = createGatewaySocket();
    if (!socket) return;

    socket.on(
      'session:update',
      (patch: Partial<SessionSummary> & { sessionId: string }) => {
        setSessions((prev) =>
          prev.map((s) =>
            s.sessionId === patch.sessionId ? { ...s, ...patch } : s,
          ),
        );
      },
    );

    socket.on('message:update', () => {
      void apiFetch<MessageSummary[]>('/admin/messages?limit=50')
        .then(setMessages)
        .catch(() => undefined);
    });

    return () => {
      socket.disconnect();
    };
  }, [user, loadAll]);

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-sm">
        Initializing WA Gateway Control Plane...
      </div>
    );
  }

  if (!user) {
    return <LoginView initialError={authError} />;
  }

  const navItems: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'sessions', label: 'Sessions & QR', icon: Smartphone },
    { id: 'api-keys', label: 'API Keys', icon: Key },
    { id: 'webhooks', label: 'Webhooks', icon: Webhook },
    { id: 'messages', label: 'Messages & DLQ', icon: MessagesSquare },
    { id: 'playground', label: 'API Playground', icon: Terminal },
    ...(user.role === 'super_admin'
      ? [{ id: 'team' as TabId, label: 'Team & Access', icon: Users }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800 bg-slate-900/60 flex flex-col">
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <MessageSquareCode className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-white leading-tight">WA Gateway</h1>
            <p className="text-[11px] text-slate-400">NestJS + BullMQ</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {user.avatarUrl && (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="w-7 h-7 rounded-full border border-slate-700 shrink-0"
              />
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{user.name}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {user.email} · {user.role}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setToken(null);
              setUser(null);
              setAuthError('');
            }}
            className="p-2 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer shrink-0"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-y-auto">
        <div className="max-w-6xl mx-auto">
          {activeTab === 'overview' && (
            <OverviewTab stats={overview} loading={loading} onRefresh={loadAll} />
          )}
          {activeTab === 'sessions' && (
            <SessionsTab sessions={sessions} onReload={loadAll} />
          )}
          {activeTab === 'api-keys' && (
            <ApiKeysTab apiKeys={apiKeys} sessions={sessions} onReload={loadAll} />
          )}
          {activeTab === 'webhooks' && (
            <WebhooksTab
              webhooks={webhooks}
              deliveries={deliveries}
              sessions={sessions}
              onReload={loadAll}
            />
          )}
          {activeTab === 'messages' && (
            <MessagesTab messages={messages} onReload={loadAll} />
          )}
          {activeTab === 'playground' && (
            <PlaygroundTab sessions={sessions} onSent={loadAll} />
          )}
          {activeTab === 'team' && user.role === 'super_admin' && (
            <TeamTab currentUserId={user.id} />
          )}
        </div>
      </main>
    </div>
  );
}
