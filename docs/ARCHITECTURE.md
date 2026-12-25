# WA Gateway — Architecture & Security Guide

## 1. Design Philosophy

WA Gateway is designed as a **centralized messaging control plane** so individual business applications (POS receipt servers, auth/OTP services, AI chatbots, server monitors) never need to manage WhatsApp sockets, anti-ban pacing, or Redis message queues themselves.

- **Fire-and-Forget Producers:** Client apps submit `POST /v1/messages` with an `Idempotency-Key` and immediately receive `202 Accepted`.
- **Single Source of Truth for Rate Limits:** All outbound traffic for a given WhatsApp number flows through one BullMQ queue (`wa-outbound`), ensuring bursts from multiple apps never trigger WhatsApp spam bans.
- **Provider Abstraction:** Both `BaileysAdapter` (unofficial WebSocket) and `MetaCloudAdapter` (official Meta Graph API) implement the same `WhatsAppSendInput -> WhatsAppSendResult` contract.

---

## 2. BullMQ Queue Topology

WA Gateway runs two BullMQ queues backed by Redis:

1. **`wa-outbound` (Priority Queue):**
   - `otp` lane (`priority: 1`): Processed first; carries an `expiresAt` timestamp (`otpTtlSeconds`). If a session was offline and reconnects after `expiresAt`, the processor marks the message `expired` and skips delivery so users never receive stale OTP codes.
   - `transactional` lane (`priority: 5`): Receipts, confirmations, and interactive bot replies.
   - `broadcast` lane (`priority: 10`): Lowest priority, paced by per-session rate limits and random typing delays.
2. **`wa-webhooks` (Async Event Delivery):**
   - Decouples WhatsApp socket event handlers from slow or temporarily offline client webhook endpoints.
   - Retries up to 4 times with exponential backoff and persists every attempt to `webhook_deliveries` (30-day TTL index) for inspection and 1-click replay.

---

## 3. Baileys Session Reliability

- Each Baileys session stores its multi-file credentials in `<BAILEYS_AUTH_DIR>/<sessionId>`.
- Credential saves are serialized through a per-session `credsSaveChain` and mirrored to `creds.json.bak` for automatic corruption recovery on restart.
- Disconnections (other than explicit `loggedOut` or manual stop) automatically reconnect using exponential backoff with jitter (`2s` up to `60s`).
- Live QR codes (`qr_ready`) and 8-digit pairing codes (`pairing_code`) are pushed in real time to authenticated Control Plane clients via Socket.io (`EventsGateway`).

---

## 4. Security Model

- **Encryption at Rest (AES-256-GCM):** Meta Cloud API access tokens and webhook signing secrets are encrypted using `MASTER_ENCRYPTION_KEY` before saving to MongoDB.
- **Hashed API Keys (SHA-256):** Plaintext `wag_live_...` keys are never stored in MongoDB—only their SHA-256 hash and non-sensitive prefix.
- **Scoped Access:** Every API key can be locked to specific `sessionId`s and permission scopes (`messages:send`, `messages:read`, `sessions:read`, `sessions:manage`, `webhooks:manage`) with per-key rate limits.
- **Signed Webhooks (HMAC-SHA256):** Every webhook request includes `X-WA-Signature-256: t=<ts>,v1=<hex>` to prevent spoofing and replay attacks.
- **30-Day Automatic Log Retention:** `messages` and `webhook_deliveries` collections use MongoDB TTL indexes (`expires: 2592000`) to keep storage bounded on MongoDB Atlas free/shared tiers.
