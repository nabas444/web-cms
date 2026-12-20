# PROGRESS: AAU Configurable Student Clearance System

Track phase status, decisions, open items, changes to existing docs, and contract gaps here. Update after every finished phase before committing `phase NN done`.

## 1. Phase status

| Phase | Name | Target | Status | Commit | Notes |
|---|---|---|---|---|---|
| 0 | Documentation sync & preparation | 12 Dec 2026 | **DONE** | `docs: sync with final report and prepare remaining files` | Part A (`00`–`05`, `001`) synced with final docx; Part B (`06`–`10`, `PROGRESS`, `phases/01`–`11`) filled. |
| 1 | Skeleton, schema, seed scenario, dev login | 15 Dec 2026 | **DONE** | *(pending commit)* | `docker compose up -d` MySQL 8 healthy; `npm run setup` executed `03_DATABASE_SCHEMA.sql` (incl. §14) cleanly; `npm run seed` idempotent (3 colleges, 21 users, 3 requests); `/api/v1/health` (`database: up`), `/auth/dev-users`, `/auth/dev-login`, and fail-fast production check all passed. |
| 2 | Google sign-in, sessions, role and scope guards | 19 Dec 2026 | **DONE** | *(pending commit)* | Live MySQL 8 `auth.db.test.js` + `endToEnd.db.test.js` (`/auth/dev-login` cookie, `/auth/me`, no `ROLE_GATE_GUARD`, `FR-042` DB trigger) + all 8 unit tests passed. |
| 3 | Design system, app shell, shared states, 360 px layout | 23 Dec 2026 | **DONE** | *(pending commit)* | Design tokens, 28 shared components, `AppShell`, real AAU seal (`aau-logo.jpg`) & `favicon.png`, `OFF-00` split sign-in, `KpiTile` top-bar polish, `en.json` i18n, `Africa/Addis_Ababa` formatters, MSW harness, and all component tests passed. |
| 4 | Workflow engine | 29 Dec 2026 | **DONE** | *(pending commit)* | Live MySQL 8 `workflow.db.test.js` (append-only `audit_log` triggers) + Express-free architecture checks + engine tests passed. |
| 5 | Student side, Undergraduate (engine proof) | 2 Jan 2027 | **DONE** | *(pending commit)* | Live MySQL 8 Undergraduate draft → submit → validation & wizard + DC-31 selective resubmit tests passed. |
| 6 | Office queue, review, Registrar completion, PDF/QR, verify, notifications | 7 Jan 2027 | **DONE** | *(pending commit)* | **CUT LINE PASSED on live MySQL 8:** full Undergraduate lifecycle through Registrar completion → official PDF with embedded real AAU seal + QR + SHA-256 hash → public `/api/v1/public/verify/:qrToken` (`HASH_OK`, unknown `404`) → `college_record NEW` → notifications & audit all verified. |
| 7 | Lost ID (two payments, Campus Police, gate display) | 11 Jan 2027 | **DONE** | *(pending commit)* | Live MySQL 8 `trg_payment_verification_bi` (`BR-045`) trigger verified + Lost ID seed (`YYYY-LI-000001`) + synthetic `demo-student-avatar.png` seeded for Campus Police photo check + `STU-46` Gate Display + all unit tests passed. |
| 8 | Evening and Graduate (configuration, form screens, Kennedy scope) | 14 Jan 2027 | **DONE** | *(pending commit)* | All 4 form field definitions & checklists seeded cleanly in MySQL 8 + Evening (`YYYY-EV-000001`) & Graduate (`YYYY-GR-000001`) demo requests + Kennedy dual-scope UI & tests passed. |
| 9 | College Admin | 18 Jan 2027 | **DONE** | *(pending commit)* | College Admin console (`UI-03`/`UI-04`), managed announcements, DC-14/DC-15/FR-042/FR-047 rules, and tests passed. |
| 10 | System Admin (incl. AI Knowledge Management, UI-02, UC-52) | 21 Jan 2027 | **DONE** | *(pending commit)* | System Admin console, CSV import service, `@google/genai` File Search + Interactions backoff, AI Knowledge Management (`UI-02`), and mocked Gemini tests passed. |
| 11 | Hardening (never dropped) + AI Clearance Assistant panel (UI-10, UC-50/51) | 24 Jan 2027 | **IN PROGRESS** | — | Scheduler (`runAllJobsOnce`) passed on live MySQL 8; Student AI Assistant (`UI-10`), security/secret bundle audit (`DIST_BUNDLE_SECRET_CHECK_OK`), and all 50 backend + 15 frontend tests passed. **Remaining before final defense:** live Google OAuth / Resend SMTP / Gemini `.env` walkthrough, Playwright E2E + axe-core WCAG 2.2 AA run, k6 load check, `mysqldump` restore check, and 10-min demo rehearsal. |

## 2. Changes to existing files (Part A — sync with final proposal report)

| File | What changed | Why | Report reference |
|---|---|---|---|
| `docs/00_OVERVIEW.md` | Added AI Clearance Assistant scope, architecture node, env vars (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FILE_SEARCH_STORE`), vocabulary (`sponsorship_status`, knowledge doc statuses, UI-01..UI-10), updated Lost ID fees (300 ETB cash / 200 ETB digital), BR-052 college/modality restriction, BR-063 no cert signatures in v1, BR-071 transfer complaint field, placed AI track in Phases 10–11 as drop-order #1, updated Section 7 open items to Section 2.3 and removed answered items. | Bring overview in sync with finalized proposal report decisions. | §1.9.2, §1.10, §2.3, Table 3.1, BR-013, BR-017, BR-047, BR-052, BR-053, BR-055, BR-063, BR-071 to BR-077, FR-035, FR-053, FR-126 to FR-135 |
| `docs/01_JOURNEY_MAP.md` | Filled empty placeholder file with Request, Task, Payment, and Knowledge Document state diagrams and end-to-end journeys for all roles + AI Clearance Assistant. | Placeholder was 0 bytes; needed for complete documentation baseline. | §2.3, §3.2, §3.4, UC-01 to UC-52 |
| `docs/02_ROLES_AND_ROUTES.md` | Added BR-052 own-college/modality rule, Table 3.1 UI numbering, AI Clearance Assistant panel (`UI-10`, Phase 11) under Student, `/admin/ai-knowledge` (`UI-02`, Phase 10) under System Admin, clarified BR-013 custodian under 6 Kilo College Admin, noted `sponsorship_status` for `is_foreign`. | Reflect AI interfaces and finalized authority/eligibility rules. | Table 3.1, BR-013, BR-052, FR-053, FR-082, FR-126 to FR-135, UC-50 to UC-52 |
| `docs/03_DATABASE_SCHEMA.sql` | Additive updates: added `sponsorship_status` & `academic_status` to `student_profile`; added `KNOWLEDGE_DOCUMENT` to `uploaded_file.purpose`; added `complaint_note` & return-reason check to `record_transfer`; updated Lost ID fee config comments (200 / 300 ETB); appended Section 14 AI Clearance Assistant & Knowledge Base tables/triggers/permissions/config. | Align schema with finalized report and consolidate chatbot extension. | FR-053, FR-126 to FR-135, BR-047, BR-052, BR-071 to BR-077, §3.3.2, Table 3.5 |
| `docs/001_chatbot_knowledge_base.sql` | Changed `indexing_status` enum `PENDING` → `UPLOADED` (default `UPLOADED`); removed `used_personal_context`, `chatbot.personal_context_enabled`, `request_id` on `chat_message`, and `STATUS_CARD`/`GET /chatbot/status-cards` references; replaced with `STATUS_REDIRECT` pointing to `/student/requests`. | Contradicted final report BR-074 / FR-129 / FR-133 (assistant never reads/sends student request data; indexing starts at `UPLOADED`). | FR-129, FR-133, BR-074, BR-075, UC-51 |
| `docs/04_openapi.yaml` | Additive updates: added `AI` tag, `AI_UNAVAILABLE`/`AI_QUOTA_EXCEEDED`/`NOT_ELIGIBLE_FOR_FORM` error codes, BR-052 eligibility note on `POST /requests`, `sponsorshipStatus` & `academicStatus` on `StudentRecord`, `ai` settings block on `PlatformSettings`, 8 `/admin/knowledge-documents*` & `/admin/ai-usage` endpoints (Phase 10), 5 `/ai/conversations*` endpoints (Phase 11), and schemas. | Provide complete API contract for AI track and finalized student/eligibility fields. | FR-053, FR-126 to FR-135, BR-052, BR-072 to BR-077, UC-50 to UC-52 |
| `docs/05_PROJECT_STRUCTURE.md` | Added `modules/ai/`, `services/geminiService.js`, `jobs/aiIndexingJob.js`, `jobs/chatRetentionJob.js`, `@google/genai`, `AiAssistantPanel.jsx`, `AiKnowledgePage.jsx`, `GEMINI_API_KEY`/`GEMINI_MODEL`/`GEMINI_FILE_SEARCH_STORE` & `STORAGE_DRIVER` in `.env.example`, updated Lost ID fee defaults (200 / 300 ETB), added AI config keys and Phase 10/11 ownership rows. | Keep folder tree, env vars, and config keys in sync with final report. | §1.9.2, BR-047, BR-076, FR-126 to FR-135, NFR-012.3 |

## 3. Open items pending institutional confirmation (Report §2.3)

| Item | Current pilot assumption / default | Status |
|---|---|---|
| Evening form number `CWR/14/07` | Stored with `form_no_status = TO_CONFIRM`, displayed as `CWR/14/07 (to confirm)`; configurable by System Admin. | `(to confirm)` |
| 6 Kilo campus list | Seeded with `CSS` and `LAW` on `6 Kilo` (uses Kennedy Library locally). | `(to confirm)` |
| Lost ID replacement bank account | Seeded placeholder `Sample Bank 1000 0000 0000` (amounts are configurable: 300 ETB cash police, 200 ETB digital Registrar, BR-047). | `(to confirm)` |
| Official AAU logo file | Real official AAU seal placed at `frontend/public/aau-logo.jpg` & `favicon.png`, embedded in Header, Sign-In, Verify, and Completion PDF. | Confirmed |
| University enforcement of Google 2-step verification | Assumed enforced by AAU Google Workspace; not built in app. | `(to confirm)` |
| University server storage | Pilot uses cloud host providers (Vercel + Railway / local disk or `stored_file_blob`). | `(to confirm)` |
| AI conversation retention period & per-student usage limits | Seeded defaults: `180` days, `3`/min, `30`/day (all configurable by System Admin, BR-076). | `(to confirm)` |
| AAU written approval for real student data & external AI service | Pilot uses synthetic data and public documents only (BR-070, NFR-013.4). | `(to confirm)` |

## 4. Contract gaps and questions

1. **Missing standalone `tailwind.config.js` / frontend manual:** Referenced by `00_OVERVIEW.md` §2 and `05_PROJECT_STRUCTURE.md` §3, but not present in `design-reference/`. Design tokens in `07_DESIGN_TOKENS_AND_COMPONENTS.md` were extracted from the four `00_*_Spec.md` files; confirm or replace when the frontend manual is added.
2. **Unresolved Corrections Register entries (`DC-16`, `DC-19`, `DC-20`, `DC-27`, `DC-29`, `DC-36`):** Not cited in `02`–`05`; left as `"to be filled after PNG review"` in `07_DESIGN_TOKENS_AND_COMPONENTS.md` rather than invented.
3. **Report UC-19 / UC-24 wording vs. BR-053:** Report UC-19 postcondition says `REGISTRAR_APPROVED` and UC-24 triggers after college-level handling, whereas BR-053 (and `00`/`03`/`04`) states the request becomes `COMPLETED` and generates the PDF when the Registrar Office approves, and the College Admin then records completion (`Mark as filed`). Implementation follows `03`/`04` and BR-053 (`COMPLETED` on Registrar approval).
4. **Report `role_assignment` vs. `student_profile` status updates:** Report states College Admin manages student status changes (drop, withdrawal, graduation, leaving) and reports them to System Admin, who applies them. Currently handled via System Admin CSV import (`POST /admin/imports`) and `student_profile.academic_status`; confirm whether a dedicated single-student edit endpoint (`PATCH /admin/users/{userId}/student`) is needed before Phase 10.
5. **Report modalities list (§1.10.2) vs. pilot `ENUM('REGULAR','EVENING')`:** Report §1.10.2 mentions 7 AAU modalities (`regular`, `extension`, `evening`, `weekend`, `summer`, `distance`, `e-learning`), while `00`/`03`/`04` scope the pilot to `REGULAR` and `EVENING`. Kept `REGULAR` and `EVENING` in `03`/`04` for the four pilot forms; confirm if additional modalities should be added to `ENUM` in Phase 1.
6. **MySQL 8 syntax validation:** **RESOLVED** — `03_DATABASE_SCHEMA.sql` (including all triggers, views, constraints, and Section 14 AI tables) executed cleanly against live Docker MySQL 8.0 with zero SQL errors; added `allowPublicKeyRetrieval: true` in `mysql2` connection configs for MySQL 8 `caching_sha2_password` over local TCP.

## 5. Decisions & Bugs
- **Decisions:** AI Clearance Assistant placed in Phase 10 (Admin Knowledge Management, UI-02, UC-52) and Phase 11 (Student Assistant Panel, UI-10, UC-50/51, limits & tests), and marked **#1 in drop order** so the Phase 1–6 cut line is untouched.
- **Blockers:** None (Docker Desktop + MySQL 8.0 are running and verified).
- **Bugs:** Fixed MySQL 8 `caching_sha2_password` (`allowPublicKeyRetrieval: true`) and parallel DB test collision (`fileParallelism: false` in `backend/vitest.config.js`).

## 6. Next step
1. **Fix 1** (`926c655`), **Fix 2** (`85e9291`), and **Fix 3** (`b15fd5a`, `51f76a5`, `c51927a`) are live on Railway (`https://web-cms.app`).
2. **Fix 4** (Resend HTTPS API migration, daily/monthly sending limits + queueing without duplicates, metadata-only `email_delivery_log`, signed raw-body Resend bounce/complaint webhook, deliverability flags & admin resend UI) is **live and verified** on `https://web-cms.app` (`15cccc3`).
3. **Fix 5** (Profile photo upload/replace/remove for all 4 roles, magic-byte + sharp resize to 512x512 WebP < 300 KB, private S3-compatible bucket driver with `local` Railway Volume fallback, photo visibility policy, and System Admin storage usage + orphan cleanup) is merged into `main` on `STORAGE_DRIVER=local`.
4. Proceed through remaining fixes strictly one at a time with Step 0 audits.
