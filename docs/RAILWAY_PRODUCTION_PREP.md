# Railway Option A1 Production Preparation Guide

> **Status:** Application code is prepared for Railway Option A1 deployment. **No Railway project, MySQL database, Volume, or domain routing has been created yet.** Do not place real secret values into this file or into Git.

---

## 1. Selected Production Architecture (Option A1 — Single Origin)

| Component | Target Configuration |
| --- | --- |
| **Web Service** | One Railway Web Service serving both built React frontend (`frontend/dist`) and Express API (`/api/v1/*`) on the same origin |
| **Production Domain** | `https://web-cms.app` |
| **Database** | Separate Railway MySQL 8 resource |
| **Persistent Storage** | Railway Volume mounted at `/app/storage` (`STORAGE_DRIVER=local`, `STORAGE_DIR=/app/storage`) |
| **Build Command** | `npm ci && npm run build` |
| **Start Command** | `npm start` (runs `node src/server.js` binding `0.0.0.0:$PORT`) |
| **Healthcheck Path** | `/api/v1/health` |

### Application Safeguards Built In
- **Same-origin SPA hosting:** When `NODE_ENV=production` (or `SERVE_FRONTEND=true`) and `frontend/dist/index.html` exists, Express serves `/assets/*` with immutable caching and falls back all non-`/api/*` `GET` routes to `frontend/dist/index.html`.
- **Reverse-proxy & cookies:** `app.set('trust proxy', 1)` in production; `HttpOnly`, `SameSite=Lax`, `Secure` cookies when `NODE_ENV=production`.
- **GIS-compatible headers:** Helmet sets `Cross-Origin-Opener-Policy: same-origin-allow-popups` and a Content-Security-Policy allowing `https://accounts.google.com/gsi/client`, `https://accounts.google.com/gsi/style`, and `https://accounts.google.com/gsi/`.
- **Production fail-fast guards:** The server refuses to start if `NODE_ENV=production` and `DEV_LOGIN_ENABLED=true`, or if `SESSION_JWT_SECRET` is a dev/placeholder value or shorter than 32 characters.
- **Scheduler deduplication:** Scheduled sweeps use both an in-process lock and a MySQL advisory lock (`GET_LOCK('aau_clearance_scheduler_sweep', 0)`) so overlapping intervals or rolling deploys do not double-execute reminders, email retries, or AI indexing.
- **Graceful shutdown:** Handles `SIGTERM` / `SIGINT` by clearing the scheduler timer, closing HTTP connections, and draining the MySQL pool.

---

## 2. Environment Variables Matrix

Enter all production values **only** in the Railway Web Service Variables dashboard (never in Git, source code, or docs).

### A. Existing Credentials Already Available Locally (Enter in Railway)
| Variable | Scope | Notes |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Backend | Existing Web OAuth Client ID (`AAU Clearance System - Web`). No client secret is needed for GIS ID-token auth. |
| `VITE_GOOGLE_CLIENT_ID` | Frontend build-time | Same public Google OAuth Web Client ID. Safe for browser bundle; only Google Client ID may be exposed via `VITE_*`. |
| `EMAIL_MODE` | Backend | `smtp` |
| `EMAIL_FROM` | Backend | `AAU Clearance System <clearance@web-cms.app>` (verified Resend domain) |
| `SMTP_HOST` | Backend | `smtp.resend.com` |
| `SMTP_PORT` | Backend | `465` |
| `SMTP_USER` | Backend | `resend` |
| `SMTP_PASSWORD` | Backend secret | Existing locally stored Resend API key (do not regenerate unless rotating) |
| `GEMINI_API_KEY` | Backend secret | Existing Google AI Studio Gemini API key. **Backend-only — never expose via `VITE_*`.** |

### B. Values You Still Need to Generate or Confirm Before Production
| Variable | Scope | Notes |
| --- | --- | --- |
| `SESSION_JWT_SECRET` | Backend secret | Generate a brand-new 64-byte random secret (`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`). Never reuse the local dev secret. |
| `GEMINI_FILE_SEARCH_STORE` | Backend | Resource ID (`fileSearchStores/...`) created once via `npm --workspace=backend run gemini:store -- ensure` after approving indexing policy. |

### C. Variables Provided Automatically by Railway
| Variable | Source | Notes |
| --- | --- | --- |
| `PORT` | Railway Web Service | Injected dynamically; backend binds `0.0.0.0:$PORT`. |
| `DB_HOST` | Reference `${{MySQL.MYSQLHOST}}` | Backend also falls back automatically to `MYSQLHOST` if `DB_HOST` is omitted. |
| `DB_PORT` | Reference `${{MySQL.MYSQLPORT}}` | Backend also falls back to `MYSQLPORT`. |
| `DB_USER` | Reference `${{MySQL.MYSQLUSER}}` | Backend also falls back to `MYSQLUSER`. |
| `DB_PASSWORD` | Reference `${{MySQL.MYSQLPASSWORD}}` | Backend also falls back to `MYSQLPASSWORD`. |
| `DB_NAME` | Reference `${{MySQL.MYSQLDATABASE}}` | Backend also falls back to `MYSQLDATABASE`. |

### D. Runtime & Domain Values Configured During Railway Setup
| Variable | Production Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables proxy trust, secure cookies, static SPA serving, and production safety checks. |
| `APP_BASE_URL` | `https://web-cms.app` | Matches CORS origin and Google Authorized JavaScript Origin. |
| `PUBLIC_VERIFY_BASE_URL` | `https://web-cms.app` | Base URL embedded in QR verification links on clearance PDFs. |
| `LOG_LEVEL` | `info` | Structured JSON logs without secrets. |
| `SESSION_COOKIE_NAME` | `aau_session` | Matches existing session cookie setting. |
| `ALLOWED_EMAIL_DOMAIN` | `aau.edu.et` | Strict exact-domain backend enforcement for Google sign-in & email delivery. |
| `DEV_LOGIN_ENABLED` | `false` | Must be `false` in production (enforced on boot). |
| `VITE_API_BASE_URL` | `/api/v1` | Same-origin relative API path. |
| `VITE_USE_MOCKS` | `false` | Disables any mock mode. |
| `STORAGE_DRIVER` | `local` | Writes PDFs, receipts, and knowledge files to the mounted Railway Volume. |
| `STORAGE_DIR` | `/app/storage` | Must match the Railway Volume mount path. |
| `SCHEDULER_ENABLED` | `true` | Runs periodic jobs under MySQL advisory lock. |
| `SCHEDULER_INTERVAL_SECONDS` | `60` | Sweep interval in seconds. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Verified accessible with supplied Gemini API key. |

---

## 3. Manual Pre-Deployment Checks

1. **Google OAuth Internal Audience Verification:** Because the Google Auth Platform audience is set to **Internal** under the AAU Google Workspace organization, test sign-in with both a real student account and a real staff/admin account to confirm both OUs belong to the same Google Workspace tenant.
2. **Database Schema Bootstrap (Non-Destructive):** On a fresh Railway MySQL instance, apply `docs/03_DATABASE_SCHEMA.sql` once (never run `db:reset` or demo seed data in production). Idempotent additive migrations run automatically on boot (`runIdempotentMigrations`).
3. **Volume Mount Check:** Mount the Railway Volume at `/app/storage` before uploading production clearance PDFs or knowledge documents, and verify files persist across a test redeploy.
4. **Gemini Free Tier Privacy & Cost Gate:** Only upload approved, public institutional clearance guides to Gemini File Search—never student PII, clearance records, or confidential documents. Approve expected embedding costs before indexing.
