# Deployment Guide — 100% Free All-Render + Neon

This guide covers deploying the platform on **$0/month free tiers** using only
the approved hosting stack in `AGENTS.md` (**Render + Neon**). A ready-to-use
Blueprint is provided in [`render.yaml`](../render.yaml).

## Target topology

| Component | Service | Plan | Notes |
|---|---|---|---|
| Frontend (React/Vite) | Render Static Site | Free ($0/mo) | Global CDN, never sleeps; `/api/*` rewrite proxies REST to backend for **first-party `SameSite=Lax` cookies** |
| Backend (Node/Express) | Render Web Service (Docker) | Free ($0/mo) | `backend/Dockerfile.prod`, health check `/api/health`, binds Render's `PORT` |
| AI service (Python/FastAPI) | Render Web Service (Docker) | Free ($0/mo) | `ai-service/Dockerfile.prod`, health check `/api/health`, readiness `/api/ready`, binds Render's `PORT` |
| Redis / BullMQ / Socket.IO | Render Key Value (Valkey) | Free ($0/mo) | 25 MB RAM, 50 connections, in-memory only, `maxmemoryPolicy: noeviction` |
| Database (PostgreSQL 16 + `pgvector`) | Neon Postgres | Free ($0/mo) | 1 GB storage, 100 CU-hours/mo, scales to zero after 5 min idle |
| Embeddings / LLM | Gemini API free tier (`gemini-embedding-001` + `gemini-3.5-flash-lite`) | Free ($0/mo) | Single `GEMINI_API_KEY` for both chat and 1536d embeddings; `openai-compatible`, `deepseek`, and `openai` also supported |

### Why Render Static Site `/api/*` Rewrite Matters

Serving the frontend on Render Static Site with a `/api/*` →
`https://<backend>.onrender.com/api/*` rewrite (placed **above** the `/*` →
`/index.html` SPA fallback) makes all REST API and refresh-cookie traffic
**first-party** on the frontend origin. Refresh cookies stay `SameSite=Lax;
Secure; HttpOnly` and work reliably under Safari ITP and Chrome third-party
cookie blocking. Socket.IO connects directly to `VITE_SOCKET_URL` using the
in-memory access JWT (`auth: { token }`), so it does not rely on cookies.

## Free-tier limits that shape the design

- **Render Web Services**: 0.1 CPU, 512 MB RAM each; sleep after 15 minutes of
  inactivity (~50–60s cold start). All free web services share **750 free
  instance hours/month**. **Do not add keep-alive pings** — two always-awake
  services would exhaust 750 hours in ~15 days.
- **Render Key Value (Valkey)**: 25 MB RAM, 50 max connections, in-memory only
  (wiped on restart), 1 free instance per workspace. Configure
  `maxmemoryPolicy: noeviction` so BullMQ never silently loses jobs. Both
  BullMQ queues enforce bounded retention (`removeOnComplete`: 24h / 1000 max;
  `removeOnFail`: 7d / 1000 max), and Node's stale-ingestion sweep recovers any
  document whose job was lost on an ephemeral restart.
- **Neon Postgres**: 1 GB storage, 100 CU-hours/month (~400 active hours at
  0.25 CU), scales to zero after 5 minutes of idle. Use the pooled URL
  (`-pooler`) for running services and the direct URL for `prisma migrate deploy`
  and `npm run db:seed`.

## 1. Create Neon Postgres

1. Create a Neon project on the Free plan in the same region as your Render
   services (e.g., `us-east-1` / Oregon).
2. Enable `pgvector` in the Neon SQL Editor:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
3. Copy both connection strings:
   - **Pooled URL** (`-pooler`, `sslmode=require`) → `DATABASE_URL` for backend and AI service.
   - **Direct (unpooled) URL** (`sslmode=require`) → `DATABASE_URL_UNPOOLED` for local/one-off migrations and seeding.

## 2. Deploy via Render Blueprint (`render.yaml`)

1. In the Render Dashboard, click **New → Blueprint** and connect your GitHub
   repository (`main` branch). Render reads [`render.yaml`](../render.yaml) and
   provisions `ai-support-redis`, `ai-support-ai`, `ai-support-backend`, and
   `ai-support-frontend`.
2. Fill in the prompted `sync: false` environment variables:
   - **`ai-support-ai`**:
     - `DATABASE_URL`: Neon pooled URL
     - `GEMINI_API_KEY`: Google AI Studio key (used for both `EMBEDDINGS_PROVIDER=gemini` and `LLM_PROVIDER=gemini`)
     - `GEMINI_CHAT_MODEL`: `gemini-3.5-flash-lite` (override if your AI Studio free tier uses a different active Gemini model)
     - `CORS_ORIGINS`: `["https://<frontend>.onrender.com"]`
   - **`ai-support-backend`**:
     - `DATABASE_URL`: Neon pooled URL
     - `AI_SERVICE_URL`: `https://<ai-service>.onrender.com`
     - `CORS_ORIGIN`: `https://<frontend>.onrender.com`
     - `TRUST_PROXY`: `2` (initial value for Static Site rewrite → Render edge → Express; verify `req.ip` on staging)
     - (`REDIS_URL` is wired automatically from `ai-support-redis`; `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are auto-generated.)
   - **`ai-support-frontend`**:
     - `VITE_API_URL`: `""` (empty string — routes REST through the `/api/*` rewrite)
     - `VITE_SOCKET_URL`: `https://<backend>.onrender.com`
3. After Render assigns the final hostnames, confirm:
   - `ai-support-frontend` **Redirects/Rewrites** has `/api/*` → `https://<actual-backend-host>.onrender.com/api/*` **above** `/*` → `/index.html`.
   - `ai-support-backend` `CORS_ORIGIN` and `ai-support-ai` `CORS_ORIGINS` match the actual frontend URL.

## 3. Run Migrations and Seed the Initial Admin

Run from your local machine against Neon's **direct (unpooled)** URL:

```powershell
cd backend
$env:DATABASE_URL_UNPOOLED = "<direct Neon URL>"
$env:DATABASE_URL = "<direct Neon URL>"
npx prisma migrate deploy

$env:NODE_ENV = "production"
$env:SEED_ADMIN_EMAIL = "<initial admin email>"
$env:SEED_ADMIN_PASSWORD = "<long random password>"
$env:SEED_ADMIN_NAME = "Admin"
npm run db:seed
```

Production seeding fails if `SEED_ADMIN_EMAIL` or `SEED_ADMIN_PASSWORD` is
missing and creates only that admin (never the development accounts).

## Environment variable reference

### Backend

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` on Render. |
| `PORT` | injected | Render sets it; defaults to `4000` locally. |
| `TRUST_PROXY` | yes (production) | Required when `NODE_ENV=production` (`0`–`10`, defaults to `0` locally). Startup fails if unset in production. Verify `req.ip` on staging (`2` behind Static Site rewrite, or `1` direct). |
| `DATABASE_URL` | yes | Neon pooled URL with `sslmode=require`. |
| `DATABASE_URL_UNPOOLED` | migrations only | Direct Neon URL. Read by `prisma.config.ts`. |
| `REDIS_URL` | yes | Wired automatically from Render Key Value (`noeviction`). |
| `AI_SERVICE_URL` | yes | Render URL of `ai-support-ai`. |
| `CORS_ORIGIN` | yes | Comma-separated frontend origins (e.g. `https://<frontend>.onrender.com`). |
| `JWT_ACCESS_SECRET` | yes | Long random value. |
| `JWT_REFRESH_SECRET` | yes | Different long random value. |
| `JWT_ACCESS_EXPIRES_IN` | no | Defaults to `15m`. |
| `JWT_REFRESH_EXPIRES_IN` | no | Defaults to `7d`. |
| `KNOWLEDGE_INGESTION_ATTEMPTS` | no | BullMQ ingestion attempts (`1`–`4`, default `4`). |
| `RATE_LIMIT_WINDOW_MS` | no | Per-instance rate-limit window in ms (default `60000`). |
| `RATE_LIMIT_API_MAX` | no | Max requests/IP/window on `/api` excluding `/health` & `/auth/*` (default `300`). |
| `RATE_LIMIT_AUTH_MAX` | no | Max requests/IP/window on `/api/auth` excluding `/logout` & `/refresh` (default `30`). |
| `RATE_LIMIT_REFRESH_MAX` | no | Max requests/IP/window on `/api/auth/refresh` and `/api/auth/logout` (default `120`). |
| `RATE_LIMIT_CHAT_MAX` | no | Max requests/user/window on `POST /api/conversations/:id/messages` (default `30`). |
| `SEED_ADMIN_EMAIL` | production seed | Required when seeding with `NODE_ENV=production`. |
| `SEED_ADMIN_PASSWORD` | production seed | Required when seeding with `NODE_ENV=production`; no default. |
| `SEED_ADMIN_NAME` | no | Defaults to `Admin`. |

### AI service

| Variable | Required | Notes |
|---|---|---|
| `ENV` | yes | `production` on Render. |
| `PORT` | injected | Render sets it; `Dockerfile.prod` binds `${PORT:-8000}`. |
| `DATABASE_URL` | yes | Neon pooled URL with `sslmode=require`. |
| `EMBEDDINGS_PROVIDER` | no | `gemini` (default, `gemini-embedding-001`) or `openai` (`text-embedding-3-small`). Never mix in one DB. |
| `GEMINI_API_KEY` | when `EMBEDDINGS_PROVIDER=gemini` or `LLM_PROVIDER=gemini` | Google AI Studio key. |
| `LLM_PROVIDER` | no | `gemini` (default), `openai`, `deepseek`, or `openai-compatible`. |
| `GEMINI_CHAT_MODEL` | no | Defaults to `gemini-3.5-flash-lite` when `LLM_PROVIDER=gemini`. |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | when `LLM_PROVIDER=openai-compatible` | Generic OpenAI-compatible chat endpoint (e.g., Groq or NVIDIA Build). |
| `OPENAI_API_KEY` / `DEEPSEEK_API_KEY` | per provider | Required only when selected. |
| `CORS_ORIGINS` | yes | JSON array of allowed origins (e.g. `["https://<frontend>.onrender.com"]`). |

### Frontend

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_URL` | yes | Empty string `""` on Render Static Site so REST uses the `/api/*` rewrite. |
| `VITE_SOCKET_URL` | yes | `https://<backend>.onrender.com` for Socket.IO. |

## Verification checklist (Gate item 18)

1. `GET https://<backend>.onrender.com/api/health` → `200`.
2. `GET https://<ai-service>.onrender.com/api/ready` → `200` (database, `pgvector`, LLM & embeddings config ready).
3. Verify `TRUST_PROXY` hop count in backend request logs (`req.ip` reflects your client IP, not Render's internal proxy).
4. In **Safari and Chrome**, sign in on `https://<frontend>.onrender.com`, reload the page (verifies first-party `SameSite=Lax` refresh cookie hydration with zero `localStorage`/`sessionStorage` entries), and sign out.
5. Upload a KB document, confirm ingestion reaches `READY`, approve it, and test both a grounded question and an out-of-scope escalation.
6. Confirm Socket.IO real-time updates (notifications and agent replies) arrive without reload.
