# WA Gateway — Multi-Session WhatsApp API Platform

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![NestJS](https://img.shields.io/badge/Backend-NestJS%2011-E0234E.svg)](https://nestjs.com/)
[![BullMQ](https://img.shields.io/badge/Queue-BullMQ%20%2B%20Redis-DC382D.svg)](https://bullmq.io/)
[![Vite + React + TS](https://img.shields.io/badge/Frontend-Vite%20%2B%20TypeScript-646CFF.svg)](https://vitejs.dev/)
[![MongoDB](https://img.shields.io/badge/Database-MongoDB%20%2F%20Atlas-47A248.svg)](https://www.mongodb.com/)

**WA Gateway** is an open-source, self-hosted, backend-heavy **Multi-Session WhatsApp API Gateway** built as a TypeScript monorepo. It centralizes WhatsApp messaging for all your applications—such as **OTP login verification**, **digital receipt delivery**, **server alerts**, and **AI chatbots**—behind one unified REST API, asynchronous **BullMQ** priority queues, and **HMAC-SHA256 signed webhooks**.

It supports **both engines** seamlessly through a unified provider adapter:
- **Baileys (`@whiskeysockets/baileys`)** — WhatsApp Personal & WhatsApp Business via WebSocket with live **QR Code** and **8-Digit Pairing Code** authentication directly from the web UI.
- **Official Meta WhatsApp Business Cloud API** — Direct Graph API integration supporting text, media, and official HSM templates with encrypted credentials at rest.

---

## Key Features

- **Unified Dual-Engine API:** Call `POST /v1/messages` once—switch between Baileys and Official Meta Cloud API simply by changing `sessionId` without modifying client application code.
- **BullMQ Priority Lanes & OTP Expiry Guard:**
  - `otp` (Priority `1`): Jumps ahead of all traffic and automatically expires if undelivered within `otpTtlSeconds` (default 120s) so stale OTPs are never sent late.
  - `transactional` (Priority `5`): Receipts, order updates, and bot replies.
  - `broadcast` (Priority `10`): Paced delivery with anti-ban rate limits.
- **Idempotency Keys:** Supply `Idempotency-Key` headers to guarantee *exactly-once* delivery even when client services retry on network timeouts.
- **Per-Session Anti-Ban Engine:** Configurable per-session rate limiting (msg/min), random human-like typing delay (`composing` → jitter → `paused`), and atomic `creds.json.bak` recovery for Baileys.
- **Scoped API Keys (SHA-256 Hashed):** Issue isolated `wag_live_...` keys per client app, restricted to specific `sessionId`s and permission scopes (`messages:send`, `messages:read`, `sessions:read`).
- **Signed Webhooks + Delivery Inspector:** Receive inbound messages and delivery receipts (`sent`, `delivered`, `read`, `failed`) signed with `X-WA-Signature-256` (HMAC-SHA256), complete with delivery logs and 1-click replay.
- **Vite TypeScript Control Plane UI:** Real-time Socket.io QR code scanner, pairing code generator, API key manager, webhook debugger, DLQ message retry, and interactive API playground.
- **Auto-Generated OpenAPI / Swagger Docs:** Interactive API documentation at `http://localhost:4000/docs`.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Clients["Client Applications"]
        C1["Auth Service (OTP)"]
        C2["POS / Receipt Service"]
        C3["AI / Community Bot"]
        C4["Monitoring Alerts"]
    end

    subgraph Gateway["WA Gateway (NestJS + BullMQ)"]
        API["REST API (/v1/messages)\nAPI Key Guard + Idempotency"]
        Q1["BullMQ: wa-outbound\n(Priority: OTP > Transactional > Broadcast)"]
        Q2["BullMQ: wa-webhooks\n(HMAC-SHA256 + Retry Backoff)"]
        P1["Baileys Adapter\n(Multi-Session WS + QR/Pairing)"]
        P2["Meta Cloud API Adapter\n(Official WhatsApp Business)"]
        WS["Socket.io Gateway\n(Live QR & Status to Vite UI)"]
        DB[("MongoDB / Atlas\n30-Day TTL Logs")]
    end

    Clients -->|"X-API-Key + Idempotency-Key"| API
    API -->|"202 Accepted"| Clients
    API --> Q1
    Q1 --> P1 & P2
    P1 & P2 -->|"Inbound & Status Events"| Q2
    Q2 -->|"POST X-WA-Signature-256"| Clients
    P1 --> WS
    API & P1 & P2 --- DB
```

---

## Monorepo Structure

```text
wa_gateway/
├── apps/
│   ├── api/                  # NestJS 11 backend, BullMQ workers, Baileys + Meta Cloud, Swagger
│   └── web/                  # Vite + React + TypeScript + Tailwind Control Plane UI
├── packages/
│   └── shared/               # Shared TypeScript types, enums, and constants
├── docs/
│   ├── API_REFERENCE.md      # Complete REST API & Webhook verification guide
│   └── ARCHITECTURE.md       # Deep dive into queues, providers, and security
├── docker-compose.yml        # Local MongoDB 7 + Redis 7
├── .env.example              # Environment template
├── LICENSE                   # MIT License
└── package.json              # npm workspaces root
```

---

## Quick Start

### Prerequisites
- **Node.js** `>= 18.18.0` (Node 20+ recommended)
- **MongoDB** (local Docker or **MongoDB Atlas** connection URI)
- **Redis** `>= 6.2` (required for BullMQ)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` (a local development `.env` is already included for quick testing):
```bash
cp .env.example .env
```
If using **MongoDB Atlas**, update `MONGODB_URI` in `.env`:
```env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/wa_gateway?retryWrites=true&w=majority
```

### 3. Start Local Infrastructure (MongoDB + Redis)
```bash
npm run infra:up
```

### 4. Build Shared Package & Run Dev Stack
```bash
npm run build:shared
npm run dev
```
- **Control Plane UI (Vite):** `http://localhost:5173`
- **NestJS API:** `http://localhost:4000`
- **Swagger / OpenAPI Docs:** `http://localhost:4000/docs`

Default bootstrap login (configurable via `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` in `.env`):
- Email: `admin@wa-gateway.local`
- Password: `changeme123`

---

## Connecting WhatsApp

### Option A: Baileys (WhatsApp Personal or Business App)
1. Open the Control Plane UI (`http://localhost:5173`) → **Sessions & QR**.
2. Click **New Session**, enter `sessionId` (e.g. `pos-receipts`), select **Baileys**, and save.
3. Click **Start / QR** — a live QR code appears via WebSocket. Scan it with **WhatsApp → Linked Devices**.
4. *(Alternative)* Enter your phone number (e.g. `628123456789`) and click **Pair Code** to link using an 8-digit pairing code.

### Option B: Official Meta WhatsApp Business Cloud API
1. Click **New Session**, select **Meta Official WhatsApp Cloud API**.
2. Enter your **Phone Number ID**, **WABA ID**, and **Permanent Access Token** (encrypted at rest using AES-256-GCM).
3. Click **Test Meta Cloud** to verify credentials against the Meta Graph API.
4. Register `https://<your-domain>/webhooks/meta` in the Meta App Dashboard using `META_WEBHOOK_VERIFY_TOKEN`.

---

## Sending Your First Message

1. Go to **API Keys** in the UI and generate a scoped key (`wag_live_...`).
2. Send a message from any backend service:

```bash
curl -X POST "http://localhost:4000/v1/messages" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: wag_live_your_api_key" \
  -H "Idempotency-Key: otp-user-42-1700000" \
  -d '{
    "sessionId": "pos-receipts",
    "to": "081234567890",
    "type": "text",
    "lane": "otp",
    "text": "Your verification code is 482910. Valid for 2 minutes."
  }'
```

Response (`202 Accepted`):
```json
{
  "messageId": "msg_1766598000000_a1b2c3d",
  "sessionId": "pos-receipts",
  "lane": "otp",
  "status": "queued",
  "expiresAt": "2026-12-25T00:02:00.000Z"
}
```

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run NestJS API (`:4000`) and Vite UI (`:5173`) concurrently |
| `npm run build` | Build `@wa-gateway/shared`, `@wa-gateway/api`, and `@wa-gateway/web` |
| `npm run typecheck` | Run TypeScript typechecking across all workspaces |
| `npm run test` | Run API unit tests (Vitest) |
| `npm run infra:up` | Start local MongoDB 7 + Redis 7 via Docker Compose |
| `npm run infra:down` | Stop local Docker Compose containers |

---

## Documentation

- [API Reference & Integration Examples](docs/API_REFERENCE.md)
- [Architecture & Security Guide](docs/ARCHITECTURE.md)
- [Ubuntu VPS Deployment Guide (systemd + Nginx, No Docker)](docs/DEPLOYMENT_VPS.md)

## License

Licensed under the [MIT License](LICENSE).
