export type SessionEngine = 'baileys' | 'meta_cloud';

export type OAuthProvider = 'github' | 'google';

export type AdminRole = 'super_admin' | 'operator';

export interface AdminUserSummary {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  isActive: boolean;
  avatarUrl?: string;
  oauthProvider?: OAuthProvider;
  githubUsername?: string;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface AuthSettingsSummary {
  allowedEmailDomains: string[];
  defaultDomainRole: AdminRole;
}

export type SessionStatus =
  | 'stopped'
  | 'initializing'
  | 'qr_ready'
  | 'pairing_code'
  | 'connected'
  | 'disconnected'
  | 'error';

export type MessageLane = 'otp' | 'transactional' | 'broadcast';

export type MessageDirection = 'outbound' | 'inbound';

export type MessageType = 'text' | 'image' | 'document' | 'template';

export type MessageStatus =
  | 'queued'
  | 'processing'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'expired';

export type WebhookEventType =
  | 'message.inbound'
  | 'message.sent'
  | 'message.delivered'
  | 'message.read'
  | 'message.failed'
  | 'session.status';

export type ApiKeyScope =
  | 'messages:send'
  | 'messages:read'
  | 'sessions:read'
  | 'sessions:manage'
  | 'webhooks:manage';

export const ALL_WEBHOOK_EVENTS: WebhookEventType[] = [
  'message.inbound',
  'message.sent',
  'message.delivered',
  'message.read',
  'message.failed',
  'session.status',
];

export const ALL_API_KEY_SCOPES: ApiKeyScope[] = [
  'messages:send',
  'messages:read',
  'sessions:read',
  'sessions:manage',
  'webhooks:manage',
];

export const LANE_PRIORITY: Record<MessageLane, number> = {
  otp: 1,
  transactional: 5,
  broadcast: 10,
};

export interface AntiBanConfig {
  maxMessagesPerMinute: number;
  minDelayMs: number;
  maxDelayMs: number;
  simulateTyping: boolean;
  autoPauseOnDisconnect: boolean;
  otpTtlSeconds: number;
}

export const DEFAULT_ANTI_BAN_CONFIG: AntiBanConfig = {
  maxMessagesPerMinute: 20,
  minDelayMs: 1500,
  maxDelayMs: 3500,
  simulateTyping: true,
  autoPauseOnDisconnect: true,
  otpTtlSeconds: 120,
};

export interface SessionSummary {
  _id: string;
  sessionId: string;
  name: string;
  engine: SessionEngine;
  status: SessionStatus;
  phoneNumber?: string;
  qrCodeDataUrl?: string;
  pairingCode?: string;
  lastError?: string;
  metaPhoneNumberId?: string;
  metaWabaId?: string;
  hasMetaAccessToken?: boolean;
  antiBan: AntiBanConfig;
  stats: {
    sentCount: number;
    failedCount: number;
    inboundCount: number;
    lastActivityAt?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeySummary {
  _id: string;
  name: string;
  prefix: string;
  allowedSessionIds: string[];
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
  isActive: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

export interface WebhookSummary {
  _id: string;
  name: string;
  sessionId: string;
  url: string;
  events: WebhookEventType[];
  secretPrefix: string;
  isActive: boolean;
  createdAt: string;
}

export interface WebhookDeliverySummary {
  _id: string;
  webhookId: string;
  sessionId: string;
  event: WebhookEventType;
  url: string;
  status: 'success' | 'failed';
  httpStatus?: number;
  durationMs: number;
  attempts: number;
  payload: Record<string, unknown>;
  responseBody?: string;
  error?: string;
  createdAt: string;
}

export interface MessageSummary {
  _id: string;
  messageId: string;
  sessionId: string;
  direction: MessageDirection;
  lane: MessageLane;
  type: MessageType;
  to: string;
  from?: string;
  idempotencyKey?: string;
  status: MessageStatus;
  providerMessageId?: string;
  payload: Record<string, unknown>;
  error?: string;
  attempts: number;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OverviewStats {
  sessions: {
    total: number;
    connected: number;
    qrReady: number;
    disconnected: number;
  };
  messages: {
    totalToday: number;
    sent: number;
    failed: number;
    queued: number;
    expired: number;
  };
  queues: {
    outbound: {
      waiting: number;
      active: number;
      delayed: number;
      completed: number;
      failed: number;
    };
    webhooks: {
      waiting: number;
      active: number;
      delayed: number;
      completed: number;
      failed: number;
    };
  };
  infra: {
    mongodb: 'connected' | 'disconnected';
    redis: 'connected' | 'disconnected';
    uptimeSeconds: number;
  };
}
