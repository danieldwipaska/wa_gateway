# VPS Production Deployment Guide (Ubuntu + systemd + Nginx, No Docker)

This guide covers deploying **WA Gateway** directly on an Ubuntu Linux VPS using native **Redis**, **MongoDB Atlas** (or local `mongod`), **systemd**, and **Nginx** with HTTPS.

---

## 1. Install Prerequisites on Ubuntu VPS

### Node.js (v20 LTS+)
Check your Node binary path (`which node`) so you can set `ExecStart` in `wa-gateway.service`.

### Native Redis Server (for BullMQ)
```bash
sudo apt update
sudo apt install -y redis-server
sudo systemctl enable --now redis-server
redis-cli ping
# Expected output: PONG
```

### MongoDB
- **Recommended:** Use **MongoDB Atlas** (`mongodb+srv://...`) to save VPS RAM and get automatic backups.
- **Alternative:** Install local `mongodb-org` and add `mongod.service` to `After=` in `wa-gateway.service`.

---

## 2. Clone, Configure `.env`, and Build

```bash
sudo mkdir -p /var/www/wa_gateway
sudo chown -R $USER:$USER /var/www/wa_gateway
cd /var/www/wa_gateway

# Clone your repo here, then install & build:
npm ci
cp .env.example .env
```

Generate strong production secrets:
```bash
openssl rand -hex 32   # Use for JWT_SECRET
openssl rand -hex 32   # Use for MASTER_ENCRYPTION_KEY
```

Edit `/var/www/wa_gateway/.env`:
```env
NODE_ENV=production
HOST=127.0.0.1
PORT=4000
CORS_ORIGIN=https://wa.your-domain.com

MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/wa_gateway?retryWrites=true&w=majority
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=

JWT_SECRET=<64-char-random-hex>
MASTER_ENCRYPTION_KEY=<64-char-random-hex>

# Store Baileys auth outside dist/ so rebuilds never wipe linked sessions
BAILEYS_AUTH_DIR=/var/www/wa_gateway/.baileys_auth

META_WEBHOOK_VERIFY_TOKEN=<your-random-meta-verify-token>
META_GRAPH_API_VERSION=v21.0

# Dashboard OAuth2 (register callback URLs: https://wa.your-domain.com/admin/auth/oauth/{github,google}/callback)
API_PUBLIC_URL=https://wa.your-domain.com
WEB_PUBLIC_URL=https://wa.your-domain.com

GITHUB_CLIENT_ID=<your-prod-github-client-id>
GITHUB_CLIENT_SECRET=<your-prod-github-client-secret>

GOOGLE_CLIENT_ID=<your-prod-google-client-id>
GOOGLE_CLIENT_SECRET=<your-prod-google-client-secret>

# Bootstrap / Break-Glass Super Admins (additional developers & domains are managed in UI -> Team & Access)
OAUTH_SUPER_ADMIN_EMAILS=you@your-domain.com
OAUTH_SUPER_ADMIN_GITHUB_USERS=your-github-username

# Leave empty in production when UI and API share the same domain via Nginx
VITE_API_URL=
```

Build all workspaces (`shared`, `api`, `web`):
```bash
npm run build
```

Ensure the service user (`www-data`) owns the Baileys auth directory so it can save WhatsApp session credentials:
```bash
sudo mkdir -p /var/www/wa_gateway/.baileys_auth
sudo chown -R www-data:www-data /var/www/wa_gateway/.baileys_auth
sudo chmod 700 /var/www/wa_gateway/.baileys_auth
```

---

## 3. Configure `systemd` Service

1. Copy the template unit file:
   ```bash
   sudo cp /var/www/wa_gateway/deployment/wa-gateway.service /etc/systemd/system/wa-gateway.service
   ```
2. Verify `ExecStart` points to your actual Node binary (`which node`, e.g. `/usr/bin/node` or `/opt/node20/bin/node`).
3. Enable and start the service:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now wa-gateway
   sudo systemctl status wa-gateway
   ```
4. View live logs anytime:
   ```bash
   sudo journalctl -u wa-gateway -f
   ```

---

## 4. Configure Nginx Reverse Proxy & HTTPS (Certbot)

```bash
sudo cp /var/www/wa_gateway/deployment/nginx-wa-gateway.conf /etc/nginx/sites-available/wa-gateway
sudo nano /etc/nginx/sites-available/wa-gateway   # Replace wa.your-domain.com
sudo ln -s /etc/nginx/sites-available/wa-gateway /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d wa.your-domain.com
```

---

## 5. Updating in Production (Zero-Data-Loss Deploy)

```bash
cd /var/www/wa_gateway
git pull
npm ci
npm run build
sudo systemctl restart wa-gateway
```
*(Because `.baileys_auth` lives outside `dist/`, your linked WhatsApp sessions reconnect automatically on restart.)*
