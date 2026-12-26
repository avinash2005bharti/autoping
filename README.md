# AutoPing — Multi-Tenant Website Uptime & Scheduled Health Monitoring Platform

AutoPing is a production-oriented multi-tenant SaaS application that monitors websites and sends scheduled HTTP health-check requests strictly within each monitor's configured **time window**, **timezone**, and **active weekdays**.

---

## Architecture

AutoPing separates responsibilities into three independently executable and deployable services:

```text
React Frontend (Vite)
        |
        | HTTPS / REST API
        v
Express REST API Server  ------>  MongoDB Database
                                        ^
                                        | Atomic job claiming & PingLog persistence
                                        |
Independent Node.js Ping Worker  -------+
        |
        | SSRF-hardened HTTP GET / HEAD (DNS pinned, redirects disabled)
        v
Registered Website Health Endpoints
```

> **Important:** The continuous scheduling loop never runs inside the Express API server. The worker runs as its own always-on Node.js process (`npm run worker`) and keeps executing scheduled pings even when no user is logged into the frontend.

---

## Project Structure

```text
autoping/
├── frontend/                  # React 18 + Vite + React Router + Axios + Recharts
│   └── src/
│       ├── components/        # Reusable UI, MonitorForm, ResponseTimeChart, Modals
│       ├── context/           # AuthContext (silent cookie refresh) & ToastContext
│       ├── layouts/           # Responsive DashboardLayout (sidebar, topbar, alerts)
│       ├── pages/             # Landing, Auth, Dashboard, Monitors, Detail, History, Settings
│       ├── services/          # Axios client with single-flight 401 refresh queue
│       └── utils/             # Luxon timezone formatting, presets, helpers
│
├── backend/                   # Node.js ES Modules + Express + Mongoose + Luxon + Zod
│   ├── src/
│   │   ├── config/            # Environment validation & MongoDB connection management
│   │   ├── controllers/       # Auth, Monitor, History, Dashboard controllers
│   │   ├── middleware/        # JWT auth, Zod validation, rate limiting, error handler
│   │   ├── models/            # User, Monitor, PingLog, RefreshToken (TTL indexed)
│   │   ├── routes/            # REST endpoints
│   │   ├── services/          # scheduler.service, ssrf.service, ping.service, stats.service
│   │   ├── workers/           # pingWorker.js (atomic claiming, concurrency, recovery)
│   │   ├── utils/             # tokens, logger (redacts secrets), errors, responses
│   │   ├── validators/        # Zod request & query schemas
│   │   ├── app.js             # Express app factory
│   │   ├── server.js          # API server entry point
│   │   └── worker.js          # Independent background worker entry point
│   └── tests/                 # Scheduler, SSRF/Ping, and MongoDB integration tests
│
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## Environment Configuration

Copy `.env.example` to `backend/.env` (and configure `VITE_API_URL` in `frontend/.env` for non-local deployments).

| Variable | Description | Default |
|---|---|---|
| `PORT` | Express API port | `5000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/autoping` |
| `JWT_ACCESS_SECRET` | Secret for signing access JWTs (min 16 chars; use 32+ random chars) | *(required)* |
| `JWT_REFRESH_SECRET` | Secret for signing refresh JWTs (min 16 chars; use 32+ random chars) | *(required)* |
| `ACCESS_TOKEN_EXPIRY` | Access token TTL | `15m` |
| `REFRESH_TOKEN_EXPIRY` | Refresh token TTL | `7d` |
| `FRONTEND_URL` | Allowed CORS origin(s), comma-separated | `http://localhost:5173` |
| `COOKIE_SECURE` | Set `true` in production HTTPS | `false` in dev |
| `COOKIE_SAME_SITE` | `lax`, `strict`, or `none` (use `none` + `COOKIE_SECURE=true` cross-origin) | `lax` |
| `WORKER_ID` | Unique identifier for this worker instance | `worker-<pid>` |
| `PING_TIMEOUT_MS` | HTTP request timeout per check | `10000` |
| `PING_MAX_RESPONSE_BYTES` | Maximum body bytes read before aborting stream | `65536` |
| `WORKER_POLL_INTERVAL_MS` | Polling interval when looking for due jobs | `2000` |
| `WORKER_LOCK_DURATION_MS` | Atomic job lock lease duration | `30000` |
| `MAX_WORKER_CONCURRENCY` | Max simultaneous outbound HTTP pings per worker | `10` |
| `MAX_MONITOR_RETRIES` | Default bounded in-window retries on failure | `2` |
| `MIN_PING_INTERVAL_MINUTES` | Minimum allowed interval | `1` |
| `ALLOWED_PING_PORTS` | Comma-separated outbound ports allowed | `80,443` |
| `VITE_API_URL` | Frontend API base URL | `/api` (proxied in dev) |

---

## Local Setup & Commands

### 1. Install Dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure Environment

Create `backend/.env` using `.env.example` as a template with strong random JWT secrets and your MongoDB URI.

### 3. Run the Three Services

Open three terminals:

```bash
# Terminal 1 — Express REST API
npm --prefix backend run dev

# Terminal 2 — Independent Monitoring Worker
npm --prefix backend run worker

# Terminal 3 — React Frontend (Vite)
npm --prefix frontend run dev
```

Frontend runs at `http://localhost:5173` (proxying `/api` to `http://localhost:5000`).

### 4. Production Commands

```bash
# Build static frontend
npm --prefix frontend run build

# Start API server
npm --prefix backend start

# Start always-on monitoring worker
npm --prefix backend run worker
```

### 5. Run Tests

```bash
npm --prefix backend test
```

Tests cover:
- Timezone-aware scheduling (start-inclusive, end-exclusive, inactive weekdays, overnight shifts, DST transitions, full-day windows, bounded in-window retries)
- SSRF defenses (private/loopback/link-local/metadata IPv4 & IPv6, NAT64, DNS rebinding, forbidden ports/schemes, redirect blocking)
- HTTP ping engine (200 GET/HEAD, 404, 500, timeout, connection refused, DNS failure, response body size cap)
- Auth, refresh token rotation & reuse detection, multi-tenant isolation, monitor CRUD, atomic concurrent job locking, expired lock recovery, and missed-job handling against a real MongoDB instance (`mongodb-memory-server`).

---

## Security Highlights

- **Passwords:** Hashed with bcrypt (12 rounds); never returned in API responses or logs.
- **Sessions:** Short-lived JWT access tokens kept in memory on the client; rotating refresh tokens stored hashed in MongoDB and sent via `HttpOnly` cookies with token-family reuse detection.
- **Multi-Tenancy:** Every private monitor, log, and dashboard query is scoped strictly by `req.user._id`. Cross-tenant IDs return `404` without leaking existence.
- **SSRF Hardening:** Validates syntax, protocol (`http`/`https` only), credentials, port allowlist, and DNS resolution against comprehensive IPv4/IPv6 blocked ranges (including cloud metadata `169.254.169.254`). Pins the resolved IP directly in Node's socket `lookup` hook to prevent DNS rebinding, disables automatic redirects, caps body size, and enforces strict timeouts.
- **Production Egress Recommendation:** Pair application-level SSRF checks with network-level egress firewall rules (blocking RFC1918, loopback, and cloud metadata CIDRs) on the worker host.

---

## Scheduling Engine Semantics

- **Start-inclusive, end-exclusive:** A `10:00`–`17:00` window runs at `10:00:00`, never at or after `17:00:00`.
- **Overnight shifts:** When `startTime > endTime` (e.g., `22:00`–`06:00`), the shift belongs to the weekday it starts on.
- **No backlog bursts:** If the worker was offline during a window, it does not fire missed pings. Inside an active window it sends one ping and resumes normal intervals; outside the window it jumps directly to the next valid window start.
- **Bounded retries:** Failed pings may retry using capped exponential backoff only if the retry timestamp remains inside the active window and strictly before the next regular interval slot.
- **Atomic locking:** Multiple workers can run concurrently; `findOneAndUpdate` ensures only one claims each due monitor, and expired locks are automatically recovered.
- **Zero-config reloads:** Editing or pausing a monitor increments its `version` and resets its schedule in MongoDB; in-flight worker pings respect version changes and never overwrite user updates.

---

## Deployment Guide

Deploy each component independently:

1. **Database:** MongoDB Atlas cluster (configure IP access list for API + Worker).
2. **Backend API:** Render / Railway / VPS running `npm start` inside `backend/`.
   - Set `NODE_ENV=production`, `COOKIE_SECURE=true`, and `COOKIE_SAME_SITE=none` (if frontend and API are on different domains).
3. **Background Worker:** Always-on worker service or VPS (`systemd` / PM2 / Docker) running `npm run worker` inside `backend/`.
   - **Do not** deploy the worker on serverless functions or auto-sleeping free tiers if continuous scheduling is required.
   - Give each worker replica a unique `WORKER_ID`.
4. **Frontend:** Vercel / Netlify / Cloudflare Pages / static host built from `frontend/` (`npm run build`, output `dist/`), with `VITE_API_URL` pointing to your deployed API (`https://api.yourdomain.com/api`). The Cloudflare Pages `_redirects` file includes the SPA fallback so direct links and browser refreshes load the React app.

---

## REST API Summary

### Health
- `GET /health` (the API's single health-check route)

### Authentication (`/api/auth`)
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/auth/me`
- `PUT /api/auth/profile`
- `PUT /api/auth/password`
- `GET /api/auth/sessions`
- `DELETE /api/auth/sessions/:sessionId`
- `DELETE /api/auth/sessions`
- `DELETE /api/auth/account`

### Monitors (`/api/monitors`)
- `GET /api/monitors`
- `POST /api/monitors`
- `GET /api/monitors/:id`
- `PUT /api/monitors/:id`
- `POST /api/monitors/:id/ping` (send and record a ping immediately, without changing its schedule)
- `DELETE /api/monitors/:id`
- `PATCH /api/monitors/:id/toggle`
- `GET /api/monitors/:id/logs` (paginated, filterable by `status` & `range`)
- `GET /api/monitors/:id/stats` (`range`: `24h`, `7d`, `30d`, `all`)

### Dashboard (`/api/dashboard`)
- `GET /api/dashboard/stats`
- `GET /api/dashboard/recent-activity`
- `GET /api/dashboard/response-times`

---

## Design Decisions & Notes

- **Password Reset Email Delivery (Brevo API or SMTP):** `POST /api/auth/forgot-password` generates a cryptographically secure, hashed, expiring reset token and revokes sessions upon reset. Configure **either** Brevo HTTP API v3 (`BREVO_API_KEY` + `BREVO_SENDER_EMAIL`) **or** Brevo SMTP relay via `nodemailer` (`BREVO_SMTP_HOST`, `BREVO_SMTP_PORT`, `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, + `BREVO_SENDER_EMAIL`) in `backend/.env` (`email.service.js`). When neither is configured in development (`NODE_ENV !== 'production'`), the reset link is returned in the response for testing.
- **No Fake Data:** When a monitor or account has no recorded `PingLog` entries, the API returns `uptimePercentage: null` and `avgResponseTime: null`, and the UI explicitly renders **"No data"** instead of fabricating `100%`.
