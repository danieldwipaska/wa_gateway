# WA Gateway — API Reference & Integration Guide

Base URL (local dev): `http://localhost:4000`  
Interactive Swagger UI: `http://localhost:4000/docs`

---

## 1. Authentication

WA Gateway separates authentication into two strict surfaces:

1. **Public Developer API (`/v1/*`)**: Authenticate using an API Key generated in the Control Plane UI:
   ```http
   X-API-Key: wag_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   ```
   *(Bearer format `Authorization: Bearer wag_live_...` is also accepted.)*

2. **Admin Control Plane API (`/admin/*`)**: Authenticate via GitHub/Google OAuth2 (`/admin/auth/oauth/:provider` -> `/admin/auth/oauth/exchange`) to obtain a Bearer JWT:
   ```http
   Authorization: Bearer <jwt_access_token>
   ```

---

## 2. Public Developer Endpoints (`/v1`)

### `POST /v1/messages` — Enqueue a WhatsApp Message
- **Required Scope:** `messages:send`
- **Optional Header:** `Idempotency-Key: <unique-id>` (prevents duplicate sends on client retries)
- **Status Code:** `202 Accepted`

#### Request Body
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `sessionId` | `string` | Yes | Target WhatsApp session ID (Baileys or Meta Cloud) |
| `to` | `string` | Yes | Recipient phone (`0812...`, `+62812...`, `62812...`, or group JID `...@g.us`) |
| `type` | `'text' \| 'image' \| 'document' \| 'template'` | Yes | Message type |
| `lane` | `'otp' \| 'transactional' \| 'broadcast'` | No | Priority lane (default: `transactional`) |
| `text` | `string` | Conditional | Required for `text` |
| `mediaUrl` | `string` | Conditional | Public URL for `image` or `document` |
| `mediaBase64` | `string` | Conditional | Base64 payload (supported on Baileys sessions) |
| `mimetype` | `string` | No | MIME type for `document` (default: `application/pdf`) |
| `filename` | `string` | No | Filename for `document` (default: `document.pdf`) |
| `caption` | `string` | No | Optional caption for `image` / `document` |
| `templateName` | `string` | Conditional | Official Meta HSM template name (`type: "template"`) |
| `templateLanguage` | `string` | No | Template language code (default: `id`) |
| `templateComponents` | `array` | No | Meta Cloud template variable components |
| `buttons` | `array` | No | Interactive quick-reply / list buttons (`{ id, text, description? }[]`, Baileys sessions) |
| `footer` | `string` | No | Optional footer text for interactive messages (Baileys sessions) |
| `disableLinkPreview` | `boolean` | No | Disable URL link preview generation (default: `false`) |
| `delayMs` | `number` | No | Optional scheduled delay in milliseconds (0 – 86,400,000) |

#### Example 1: Sending an OTP (Priority 1 + Auto-Expiry)
```bash
curl -X POST "http://localhost:4000/v1/messages" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: wag_live_xxx" \
  -H "Idempotency-Key: otp-login-9981" \
  -d '{
    "sessionId": "otp-official",
    "to": "081234567890",
    "type": "text",
    "lane": "otp",
    "text": "Kode OTP login Anda: 739204. Jangan bagikan ke siapa pun."
  }'
```

#### Example 2: Sending a PDF Receipt (Document)
```bash
curl -X POST "http://localhost:4000/v1/messages" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: wag_live_xxx" \
  -H "Idempotency-Key: receipt-INV-2026-0042" \
  -d '{
    "sessionId": "billing-wa",
    "to": "6281234567890",
    "type": "document",
    "lane": "transactional",
    "mediaUrl": "https://cdn.example.com/receipts/INV-2026-0042.pdf",
    "filename": "Receipt-INV-2026-0042.pdf",
    "caption": "Terima kasih atas kunjungan Anda!"
  }'
```

#### Example 3: Sending an Official Meta Cloud Template
```bash
curl -X POST "http://localhost:4000/v1/messages" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: wag_live_xxx" \
  -d '{
    "sessionId": "meta-business-prod",
    "to": "6281234567890",
    "type": "template",
    "lane": "otp",
    "templateName": "login_otp_code",
    "templateLanguage": "id",
    "templateComponents": [
      {
        "type": "body",
        "parameters": [{ "type": "text", "text": "482910" }]
      }
    ]
  }'
```

---

### `GET /v1/messages/:messageId` — Check Message Delivery Status
- **Required Scope:** `messages:read`
- Returns full message status (`queued`, `processing`, `sent`, `delivered`, `read`, `failed`, `expired`), `providerMessageId`, and error details if any.

### `GET /v1/sessions` — List Authorized Sessions
- **Required Scope:** `sessions:read`
- Returns the WhatsApp sessions this API key is allowed to access along with live `status` and `phoneNumber`.

---

## 3. Webhook Events & HMAC-SHA256 Verification

When you register a webhook in the UI, WA Gateway sends HTTP `POST` requests with:
- `X-WA-Event`: e.g. `message.inbound`, `message.sent`, `message.delivered`, `message.read`, `message.failed`, `session.status`
- `X-WA-Signature-256`: `t=<unix_timestamp>,v1=<hmac_sha256_hex>`

### Payload Format
```json
{
  "id": "42",
  "event": "message.inbound",
  "sessionId": "support-bot",
  "timestamp": "2026-12-25T00:15:00.000Z",
  "data": {
    "messageId": "in_1766598900000_x9y8z7",
    "from": "6281234567890@s.whatsapp.net",
    "isGroup": false,
    "type": "conversation",
    "text": "help",
    "pushName": "Alex"
  }
}
```

### Verifying Signatures in Your Client App (Node.js / Express / NestJS)
```typescript
import crypto from 'crypto';

export function verifyWaGatewayWebhook(
  rawBody: string,
  signatureHeader: string,
  signingSecret: string,
  toleranceSeconds = 300,
): boolean {
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((kv) => kv.split('=').map((s) => s.trim())),
  );
  const ts = Number(parts.t);
  const provided = parts.v1;
  if (!Number.isFinite(ts) || !provided) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > toleranceSeconds) return false;

  const expected = crypto
    .createHmac('sha256', signingSecret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

---

## 4. Admin Control Plane Endpoints (`/admin`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/admin/auth/providers` | List enabled OAuth2 providers (`github`, `google`) |
| `GET` | `/admin/auth/oauth/:provider` | Start OAuth2 login flow (`github` or `google`) |
| `POST` | `/admin/auth/oauth/exchange` | Exchange one-time OAuth callback code for admin JWT |
| `GET` | `/admin/auth/me` | Get current authenticated admin |
| `GET/POST/PATCH/DELETE` | `/admin/auth/users` | Manage authorized developers & roles (`super_admin` only) |
| `GET/PATCH` | `/admin/auth/settings` | Manage allowed email domains & default role (`super_admin` only) |
| `GET` | `/admin/overview` | Live sessions, messages, BullMQ queues, & infra health |
| `GET/POST` | `/admin/sessions` | List or create Baileys / Meta Cloud sessions |
| `PATCH/DELETE` | `/admin/sessions/:sessionId` | Update anti-ban/Meta config or remove session |
| `POST` | `/admin/sessions/:sessionId/start` | Start Baileys socket (emits live QR via WebSocket) |
| `POST` | `/admin/sessions/:sessionId/stop` | Stop session cleanly |
| `POST` | `/admin/sessions/:sessionId/reset-auth` | Wipe Baileys auth state and generate a fresh QR |
| `POST` | `/admin/sessions/:sessionId/pairing-code` | Generate 8-digit WhatsApp pairing code |
| `POST` | `/admin/sessions/:sessionId/test-meta` | Verify Meta Cloud API token & Phone Number ID |
| `GET/POST` | `/admin/api-keys` | List or generate scoped `wag_live_...` API keys |
| `PATCH/DELETE` | `/admin/api-keys/:id` | Toggle active/revoked or delete API key |
| `GET/POST` | `/admin/webhooks` | List or register HMAC-signed webhooks |
| `POST` | `/admin/webhooks/:id/test` | Send a test webhook event |
| `GET` | `/admin/webhooks/deliveries` | View recent webhook delivery logs |
| `POST` | `/admin/webhooks/deliveries/:id/replay` | Replay a failed webhook delivery |
| `GET` | `/admin/messages` | Query message logs (`sessionId`, `status`, `lane`, `search`) |
| `POST` | `/admin/messages/:messageId/retry` | Re-enqueue a failed or expired message |
| `GET` | `/health` | Public liveness probe |
