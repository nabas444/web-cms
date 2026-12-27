# AAU Clearance Management System — Master Upgrade Fix Report

- **Branch:** `fix/master-upgrade` (branched from `main` at `2b47d14`)
- **Status:** Committed locally — **NOT pushed, merged, or deployed**
- **Verification Environment:** Local Node.js + Local Docker MySQL 8 (`127.0.0.1:3306`, test database `aau_clearance_test`, container `web-cms-mysql-1`). Zero production or shared databases were touched.
- **External Integrations in Automated Tests:** Synthetic data only; Google OAuth, Resend, and Gemini calls were mocked in automated tests.

---

## 1. Final Automated Verification Summary

| Check | Scope | Result |
|---|---|---|
| Backend Unit + Live MySQL Integration Tests (`REQUIRE_DB_TESTS=true`) | 75 test files (including all live Docker MySQL `.db.test.js` suites + `bulkImportE2E.db.test.js`) | **75 / 75 passed — 280 / 280 tests passed, 0 failed, 0 skipped** |
| Frontend Unit & Component Tests | 43 test files (Vitest + jsdom + React Testing Library) | **43 / 43 passed — 111 / 111 tests passed, 0 failed, 0 skipped** |
| ESLint (`npm run lint`) | `backend` (`src`, `tests`) + `frontend` (`src`) | **Passed — 0 errors** |
| Production Build (`npm run build`) | `frontend` Vite build (`dist/`) | **Passed** (`dist/index.html` has 0 inline `<script>` tags; `dist/theme-init.js` present) |
| Live Encrypted Backup & Restore Rehearsal (`U24`) | Local Docker MySQL throwaway DB (`aau_restore_rehearsal`) | **Passed** (61 tables, 25 triggers, 31 files restored and verified via SHA-256 manifest) |

---

## 2. Master Results Table (`U1`–`U28` & Extra Audit `N1`–`N12`)

### Phases 0–6 (`U1`–`U28`)

| ID | Phase | Verdict | Commit | Files Changed | Test Added / Updated | Test Result | Remaining Risk |
|---|---|---|---|---|---|---|---|
| **U23** | 0 | **CONFIRMED** | `24f77d5` | `.github/workflows/ci.yml`, `backend/tests/helpers/dbTestHelper.js`, `backend/tests/integration/adminOfficesTransferAndEdit.db.test.js`, `backend/tests/integration/coreFormCatalog.db.test.js`, `backend/tests/integration/fix11AuthorityProposals.db.test.js`, `backend/tests/integration/notificationsReadBatch.db.test.js` | `backend/tests/unit/ciDbRequirement.test.js` (4 tests) | **PASS** (4/4 unit + all DB integration suites executed with `REQUIRE_DB_TESTS=true`) | Workflow file has not yet executed on a live GitHub Actions runner until pushed. |
| **U24** | 0 | **CONFIRMED** | `8fd6cac` | `scripts/backup.js`, `scripts/restore.js`, `package.json` | `backend/tests/unit/backupRestore.test.js` (4 tests) + live encrypted backup/restore rehearsal into throwaway Docker DB | **PASS** (4/4 unit + live rehearsal: 61 tables, 25 triggers, 31 files) | Scheduled cron/Task Scheduler automation on an operator workstation still needs to be registered by the team; backup egress from Railway counts toward trial credit. |
| **U1** | 1 | **CONFIRMED** | `2b3079e` | `backend/src/engine/payments.js` | `backend/tests/integration/u1PaymentUpload.db.test.js` (test 1 of 2: Lost-ID receipt upload/re-upload) | **PASS** (2/2 total in file on live MySQL: upload + re-upload -> version 2, single current file; demo avatar covered under `N9`) | Manual verification of Lost-ID receipt upload in deployed browser with live storage driver is still recommended. |
| **U2** | 1 | **CONFIRMED** | `cb540ac` | `backend/src/middleware/upload.js`, `backend/src/middleware/errorHandler.js`, `backend/src/modules/requests/service.js`, `backend/src/modules/admin/routes.js`, `backend/src/modules/ai/adminRoutes.js`, `backend/src/modules/me/routes.js` | `backend/tests/unit/u2UploadLimits.test.js` (3 tests) | **PASS** (3/3: oversized upload rejected 413 early; 10-document cap enforced) | High concurrency of multiple simultaneous 10 MB uploads could still approach Railway's 0.5 GB RAM ceiling; keep `upload.max_mb` modest (e.g. 5–10 MB). |
| **U16** | 2 | **CONFIRMED** | `5bc1137` | `backend/src/db/migrations.js`, `backend/src/server.js` | `backend/tests/unit/u16StartupMigrations.test.js` (4 tests) | **PASS** (4/4: `GET_LOCK('aau_migrations', 60)` awaited strictly before `app.listen`, lock always released in `finally`) | If MySQL is unreachable at boot for >60s, startup fails cleanly and Railway restarts the container (intended fail-fast behavior). |
| **U5** | 2 | **CONFIRMED** | `d76d925` | `backend/src/db/tx.js`, `backend/src/services/notificationService.js`, `backend/src/jobs/emailRetryJob.js` | `backend/tests/unit/u5EmailOutbox.test.js` (4 tests) | **PASS** (4/4: slow/failing mailer never holds DB lock; rollback discards hooks; stale `PENDING` >60s rows recovered by retry job) | If the Node process crashes between `commit()` and after-commit dispatch, delivery is delayed up to the next `emailRetryJob` cycle (recovered automatically). |
| **U4** | 2 | **CONFIRMED** | `12943e0` | `backend/src/db/migrations.js`, `backend/src/services/auditService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/modules/ai/studentService.js`, `docs/03_DATABASE_SCHEMA.sql`, `docs/03_DATABASE_SCHEMA_PROD.sql` | `backend/tests/integration/u4AuditCounter.db.test.js` (3 tests) + updated mock expectations in 4 unit tests | **PASS** (3/3 on live MySQL: 50 parallel pool writes + 20 parallel tx writes with 0 duplicate `audit_ref` collisions; migration backfill idempotent) | None observed; increments run on caller `db`/`conn` to avoid connection-pool self-deadlock. |
| **U10** | 3 | **CONFIRMED** | `df0df62` | `backend/src/config/env.js`, `backend/src/middleware/requirePermission.js`, `backend/src/modules/admin/rolePermissionsService.js`, `backend/src/server.js`, `backend/vitest.config.js`, `backend/tests/helpers/permissionTestHelper.js`, `backend/tests/unit/permissionFoundation.test.js` | `backend/tests/unit/u10PermissionsDefault.test.js` (2 tests) | **PASS** (2/2 + full 4-phase live DB permission parity suites passed) | **Deploy impact:** `PERMISSIONS_ENFORCEMENT` now defaults to `database`. If Railway currently has `PERMISSIONS_ENFORCEMENT=legacy` explicitly set, that env var overrides the default until removed or set to `database`. |
| **U6** | 3 | **CONFIRMED** | `b223a81` | `backend/src/modules/ai/studentService.js` | `backend/tests/unit/u6AiUncitedRefusal.test.js` (3 tests) | **PASS** (3/3: uncited LLM text replaced with fixed refusal; citations verified against `APPROVED` + `INDEXED` DB rows) | Live Gemini File Search grounding metadata format variations should be spot-checked after deploy when Gemini key/store are active. |
| **U7** | 3 | **CONFIRMED** | `8baedef` | `backend/src/utils/csv.js`, `backend/src/modules/audit/service.js`, `backend/src/modules/admin/usersService.js`, `backend/src/modules/admin/academicStructureService.js`, `backend/src/modules/college/academicStructureService.js`, `backend/src/modules/college/peopleService.js`, `frontend/src/design-system/utils/csvExport.js`, `frontend/src/features/system-admin/AdminRolesPage.jsx` | `backend/tests/unit/u7CsvFormulaInjection.test.js` (4 tests), `frontend/tests/u7CsvFormulaInjection.test.js` (1 test) | **PASS** (5/5: `=`, `+`, `-`, `@`, tab/CR, and leading-space formulas neutralized across all CSV writers) | Prefixing `'` on strings starting with `+`/`-` (e.g. phone numbers like `+251...`) is intentional spreadsheet safety and preserves literal display in Excel/Sheets. |
| **U14** | 3 | **CONFIRMED** | `8d8cd26` | `backend/src/services/sessionService.js`, `backend/src/modules/admin/service.js`, `backend/src/modules/admin/officeService.js`, `backend/src/services/importService.js` | `backend/tests/integration/u14RoleConflictLockout.db.test.js` (3 tests) | **PASS** (3/3 on live MySQL: Student/Admin, Student/Officer move, and Staff-as-Student import all rejected with `409 ROLE_COMBINATION_NOT_ALLOWED`) | Existing legacy accounts (if any already had dual Student+Staff rows before this fix) are still blocked at sign-in by `validateResolvedRoleIntegrity` until cleaned up by System Admin. |
| **U11** | 3 | **CONFIRMED** | `3c52f89` | `backend/src/utils/fileMagic.js`, `backend/src/middleware/upload.js`, `backend/src/modules/ai/adminService.js`, `backend/src/modules/files/controller.js`, `backend/src/modules/office/controller.js` | `backend/tests/unit/u11FileMagicValidation.test.js` (5 tests) + updated `backend/tests/unit/phase05.test.js` | **PASS** (5/5 + 5/5: fake PNG/PDF/DOCX rejected 415; raster images re-encoded via `sharp`; downloads use sanitized filenames, `attachment`, `nosniff`, and `CSP: sandbox`) | PDFs are verified by `%PDF-` header magic bytes (not deep-sanitized); `Content-Disposition: attachment` + `CSP: sandbox` prevents inline script execution in browsers. |
| **U3** | 3 | **CONFIRMED** | `60b5803` | `backend/src/services/sessionService.js`, `backend/src/middleware/session.js`, `backend/src/modules/auth/service.js`, `frontend/src/api/client.js`, `frontend/src/auth/AuthContext.jsx`, `frontend/src/app-shell/Header.jsx`, `frontend/src/app-shell/roleScope.js` | `backend/tests/unit/u3ActingAssignmentSwitcher.test.js` (2 tests), `frontend/tests/u3OfficeSwitcher.test.jsx` (2 tests) | **PASS** (4/4: valid `X-Acting-Assignment` switches office/role; forged/inactive assignment returns 403; switcher renders in Header for multi-office officers) | Multi-office switcher UX should be verified in a real browser with an account assigned to two offices. |
| **U13** | 3 | **CONFIRMED** | `36f8b16` | `backend/src/modules/public/routes.js`, `frontend/src/features/public/VerifyPage.jsx` | `backend/tests/unit/u13PublicVerifyIntegrity.test.js` (2 tests) | **PASS** (2/2: `HASH_MISMATCH` and `FILE_MISSING` return `valid: false` with warning message; UI renders tamper warning) | Public verification displays student name and approving officers to anyone holding the QR token (per UC-25/FR-105; confirm privacy expectations with AAU). |
| **U15** | 3 | **CONFIRMED** | `d32ab4c` | `backend/src/services/userSessionService.js` | Updated `backend/tests/integration/activeSessions.db.test.js` (4 tests) | **PASS** (4/4 on live MySQL: deleted/missing `user_session` row returns `401 SESSION_REVOKED`, never auto-recreated) | **Deploy note:** Any pre-Fix-10 JWT cookie without a `user_session` row will be asked to sign in again (normal behavior since Fix 10 has been live). |
| **U12** | 3 | **CONFIRMED** | `ab25b7e` | `frontend/index.html`, `frontend/public/theme-init.js`, `backend/src/app.js`, `backend/src/db/migrations.js`, `backend/src/middleware/rateLimit.js`, `backend/src/modules/{admin,ai/student,auth,me,public}/routes.js`, `docs/03_DATABASE_SCHEMA.sql`, `docs/03_DATABASE_SCHEMA_PROD.sql` | `backend/tests/unit/u12RateLimitAndCsp.test.js` (2 tests) | **PASS** (2/2 + `npm run build` confirms zero inline scripts in `dist/index.html`) | `style-src` still includes `'unsafe-inline'` for Recharts/Tailwind inline style attributes; `script-src` has zero `'unsafe-inline'`. Verify Google Sign-In button rendering under tightened CSP in production browser. |
| **U27** | 3 | **PARTLY** (quota non-atomic confirmed; errors were already partly sanitized, hardened further + PII guard added) | `460a455` | `backend/src/modules/ai/studentService.js` | `backend/tests/unit/u27AiQuotaAndErrors.test.js` (3 tests) | **PASS** (3/3: atomic `rate_limit_bucket` quota reservation under `Promise.all`; raw provider errors never returned; AAU IDs/emails/phones blocked before Gemini call) | PII regex guards AAU IDs, emails, and Ethiopian/international phone numbers; free-text names without structured identifiers still rely on user compliance and prompt policy. |
| **U8** | 4 | **CONFIRMED** | `b83f0f6` | `backend/src/services/fileStorage.js`, `backend/src/services/pdfService.js`, `backend/src/engine/completion.js`, `backend/src/jobs/aiIndexingJob.js`, `backend/src/modules/public/routes.js`, `backend/src/modules/requests/controller.js`, `backend/src/db/migrations.js`, `docs/03_DATABASE_SCHEMA.sql`, `docs/03_DATABASE_SCHEMA_PROD.sql` | `backend/tests/unit/u8StorageDriverPdfAndAi.test.js` (3 tests) | **PASS** (3/3: PDF write/read/hash-verify + AI indexing work across `local`, `database`, and `s3` drivers) | Live S3 bucket integration (`STORAGE_DRIVER=s3`) was verified with mocked S3 client locally; must be smoke-tested against the real Railway S3 bucket if enabled. |
| **U17** | 4 | **CONFIRMED** | `9c97ad0` | `backend/src/services/fileStorage.js`, `backend/src/modules/admin/routes.js` | `backend/tests/integration/u17OrphanCleanup.db.test.js` (1 test) | **PASS** (1/1 on live MySQL: queries `completion_document.pdf_path`, `uploaded_file`, `user_account.photo_file_id`, `knowledge_document_version.original_file_id`; `dryRun=true` reports orphans without deleting; live files never deleted) | Run `POST /api/v1/admin/storage/cleanup-orphans?dryRun=true` first before any production deletion. |
| **U9** | 4 | **CONFIRMED** | `98bd419` | `backend/src/jobs/scheduler.js`, `backend/src/jobs/emailRetryJob.js`, `backend/src/server.js` | `backend/tests/unit/u9FreeTierResilience.test.js` (2 tests) | **PASS** (2/2: wake-up catch-up sweep guarded by `GET_LOCK`; transactional emails prioritized over reminders in `QUEUED_LIMIT` drain; expired `rate_limit_bucket` rows pruned) | Free-tier limits (Railway sleep/credits, Resend 100/day, Gemini free tier) remain vendor-imposed operational bounds; monitor Railway billing and Resend quota dashboard. |
| **U19** | 5 | **CONFIRMED** | `0eb5437` | `frontend/src/features/college-admin/CollegeOverduePage.jsx`, `CollegeRecordDetailPage.jsx`, `CollegeRequestDetailPage.jsx`, `frontend/src/features/office/DecisionRecordedPage.jsx`, `frontend/src/features/student/RequestDetailPage.jsx`, `frontend/src/features/system-admin/AdminManagementPages.jsx` | `frontend/tests/u19ActionErrorHandling.test.jsx` (3 tests) | **PASS** (3/3: forced 500s render visible danger `InfoBanner` without unhandled rejections) | Low; all previously unguarded action handlers now display visible errors. |
| **U20** | 5 | **CONFIRMED** | `4af1036` | `backend/src/modules/requests/repo.js`, `backend/src/modules/requests/service.js`, `frontend/src/features/student/CorrectResubmitPage.jsx`, `frontend/src/features/student/RequestDetailPage.jsx`, `frontend/src/features/student/RequestPart2Page.jsx`, `frontend/src/features/student/components/DocumentUploader.jsx` | `frontend/tests/u20CorrectionAndUploader.test.jsx` (2 tests) | **PASS** (2/2: inline `PaymentEvidenceForm` renders outside outer `<form>` on `RETURNED` police receipt; `DocumentUploader` uses `document_requirement` selector and hides Remove when `allowRemove={false}`) | Verify full Lost-ID return -> re-upload police receipt -> resubmit round-trip in browser. |
| **U18** | 5 | **CONFIRMED** | `2030786` | `backend/src/modules/admin/service.js` | `backend/tests/unit/u18SettingsConflict.test.js` (1 test) | **PASS** (1/1: partial update merges stored `reminderAfterDays`/`overdueAfterDays` before checking `overdue > reminder`) | None. |
| **U21** | 5 | **CONFIRMED** | `22b0892` | `backend/src/middleware/errorHandler.js` | `backend/tests/unit/u21MalformedJson.test.js` (2 tests) | **PASS** (2/2: malformed JSON -> `400 VALIDATION_FAILED`; oversized body -> `413 FILE_TOO_LARGE`) | None. |
| **U22** | 5 | **CONFIRMED** | `6de5772` | `backend/src/db/migrations.js`, `backend/src/modules/admin/userImportService.js`, `backend/src/services/importService.js`, `docs/03_DATABASE_SCHEMA.sql`, `docs/03_DATABASE_SCHEMA_PROD.sql` | `backend/tests/integration/u22PersistentImportBatch.db.test.js` (2 tests) | **PASS** (2/2 on live MySQL: staged payloads survive restart/memory clear and are cleared to `NULL` on commit) | Large CSV batches temporarily store JSON in `import_batch.staged_payload` until committed (cleared on commit); abandoned uncommitted batches retain payload until pruned. |
| **U25** | 6 | **CONFIRMED** | `716f78b` | `docs/04_openapi.yaml` | `backend/tests/unit/u25OpenapiParity.test.js` (3 tests) | **PASS** (3/3: valid OpenAPI 3.x YAML, unique `operationId`s, 0 undocumented Express routes across all 208 `/api/v1` endpoints, 0 stale spec operations) | Newly added operations document paths/methods/roles/summaries; full request/response JSON schemas for newer admin/academic-structure sub-routes can be expanded incrementally. |
| **U26** | 6 | **CONFIRMED** | `67650f5` | `backend/src/utils/pagination.js`, `backend/src/modules/announcements/routes.js`, `backend/src/modules/manage-announcements/routes.js`, `backend/src/modules/college/routes.js`, `backend/src/modules/college/service.js`, `backend/src/modules/proposals/service.js`, `backend/src/modules/admin/officeService.js`, `backend/src/modules/admin/service.js`, `backend/src/modules/ai/adminRoutes.js`, `backend/src/modules/ai/adminService.js`, `backend/src/modules/ai/studentRoutes.js`, `backend/src/modules/ai/studentService.js`, `frontend/src/features/shared/AnnouncementsPage.jsx` | `backend/tests/unit/u26ListPagination.test.js` (3 tests) + `announcements.db.test.js` (1 test) | **PASS** (4/4: SQL `LIMIT ? OFFSET ?` enforced with hard max cap on all 11 endpoints; explicit `?page=&pageSize=` returns `{ page, pageSize, total, items }`; `AnnouncementsPage` wired to server-side pagination) | Backwards-compatible array responses when `?page` is omitted are hard-capped (100–200 rows) to prevent unbounded memory loads while keeping existing callers unbroken. |
| **U28** | 6 | **CONFIRMED (List Only)** | — | None (not built per instructions) | N/A | N/A | See Section 4 below for the complete list of deferred/unbuilt features. |

### Extra Audit of Skimmed Areas (`N1`–`N12`)

| ID | Area | Verdict | Commit | Files Changed | Test Added / Updated | Test Result | Remaining Risk |
|---|---|---|---|---|---|---|---|
| **N1** | Existing backend auth/email unit tests | **CONFIRMED** | `cfbbaae` | `backend/tests/unit/emailNotificationAudit.test.js`, `backend/tests/unit/auditRedesign.test.js`, `backend/tests/unit/welcomeEmail.test.js` | Updated stale mock fixtures (`tx.js` partial mock, `createUserSession` dep injection, valid student profile record) without weakening assertions | **PASS** (26/26 across 3 suites) | None. |
| **N2** | Existing backend `phase09` test | **CONFIRMED** | `4fcbf27` | `backend/tests/unit/phase09.test.js` | Aligned error-message regex with Fix 9 plain-language rule (`cannot be combined` instead of removed `FR-042` code) | **PASS** (2/2) | None. |
| **N3** | Existing frontend KPI & Office Dashboard tests | **CONFIRMED** | `401b8dc` | `frontend/tests/unit/clickableKpiCards.test.jsx`, `frontend/tests/unit/officeDashboard.test.jsx` | Fixed heading role query + async wait for `Dec 2026` and aligned sequential gating assertion with Fix 9 (plus negative spec-code check) | **PASS** (7/7) | None. |
| **N4** | Admin user import route (`admin/routes.js:363`) | **CONFIRMED** | `1a7d2bb` | `backend/src/modules/admin/routes.js` | `backend/tests/unit/n4MalformedImportMapping.test.js` (1 test) | **PASS** (1/1: malformed JSON in multipart `mapping` field now returns `422 VALIDATION_FAILED` instead of `500`) | None. |
| **N5** | Numeric route params across 8 backend routers | **CONFIRMED** | `1d1f7bd` | `backend/src/middleware/validateParams.js`, `backend/src/modules/{admin,college,office,requests,files,ai/admin,ai/student,lookups}/routes.js` | `backend/tests/unit/n5NumericRouteParams.test.js` (1 test, 13 route probes) | **PASS** (1/1: non-numeric `:id` params rejected with `404 NOT_FOUND` instead of passing `NaN` to MySQL and throwing `500 Unknown column 'NaN'`) | None. |
| **N6** | Legacy `deactivateUser` service (`admin/service.js:981`) | **CONFIRMED** | `4bbc265` | `backend/src/modules/admin/service.js` | `backend/tests/unit/n6DeactivateUserSessions.test.js` (2 tests) | **PASS** (2/2: verifies target user existence with `FOR UPDATE` -> 404 if missing, and revokes all active `user_session` rows inside transaction) | None. |
| **N7** | Design-system `Dialog.jsx` accessibility | **CONFIRMED** | `70e3396` | `frontend/src/design-system/components/Dialog.jsx` | `frontend/tests/unit/n7DialogUniqueId.test.jsx` (1 test) | **PASS** (1/1: uses React `useId()` so stacked dialogs never collide on duplicate `id="aau-dialog-title"`) | None. |
| **N8** | Rate-limit mock safety & DB test stability | **CONFIRMED** | `91a7e04` | `backend/src/middleware/rateLimit.js`, `backend/tests/unit/welcomeEmail.test.js`, `backend/vitest.config.js` | Verified via `phase02.test.js`, `welcomeEmail.test.js`, `fix11AuthorityProposals.db.test.js`, `permissionPhase4Platform.db.test.js`, and full 74-file suite | **PASS** (74/74 files, 276/276 tests, 0 unhandled rejections) | None. |
| **N9** | Local demo seed avatar upload (`seed/people.js`) | **CONFIRMED** | `075511a` | `backend/src/seed/people.js` | `backend/tests/integration/u1PaymentUpload.db.test.js` (test 2 of 2: demo Lost-ID student avatar attached without failing `saveUploadedFile`) | **PASS** (2/2 in `u1PaymentUpload.db.test.js`; silent `catch` replaced with `logger.warn`; no accounts added) | Local/test seed only (`seed/run.js` refuses to run in production). |
| **N10** | Strict program matching in `userImportService.validateMappedUserRows` | **CONFIRMED** | `0122627` | `backend/src/modules/admin/userImportService.js` | `backend/tests/integration/bulkImportE2E.db.test.js` (blank program, unknown program, wrong level/modality all rejected; exact match accepted) | **PASS** (4/4 in `bulkImportE2E.db.test.js`) | None. |
| **N11** | DB referential validation, XLSX support, & idempotent program re-import in `importService` | **CONFIRMED** | `0122627` | `backend/src/services/importService.js`, `backend/src/modules/admin/routes.js` | `backend/tests/integration/bulkImportE2E.db.test.js` (colleges, departments, programs, students via CSV & XLSX: unknown FKs reported in validation, program re-import upserts cleanly without failing batch) | **PASS** (4/4 in `bulkImportE2E.db.test.js`) | None. |
| **N12** | Honest `UPDATE` mode for role/office/college changes in `userImportService` | **CONFIRMED** | `0122627` | `backend/src/modules/admin/userImportService.js` | `backend/tests/integration/bulkImportE2E.db.test.js` (safe student college/program sync applied; officer office/college change & role changes rejected and reported in `notApplied`/`errors`, never silently counted as `updated`) | **PASS** (4/4 in `bulkImportE2E.db.test.js`) | Role/office reassignments remain intentionally handled via User Detail / Office Management to preserve session revocation and open-task stranding guards. |

### Other Skimmed-Area Audit Observations (Clean / Informational)
- **Design-system tokens & XSS check:** Zero hard-coded hex colors found in `frontend/src/design-system/components/`, `frontend/src/features/system-admin/`, or `frontend/src/features/college-admin/`. Zero `dangerouslySetInnerHTML` or `eval()` calls in `frontend/src/`.
- **Spec-code UI hygiene:** Zero rendered requirement codes (`FR-xxx`, `BR-xxx`, `NFR-xxx`) found in UI strings (confirmed by `frontend/tests/unit/noSpecText.test.js` passing 2/2; only code comments remain).
- **Seed scripts:** `backend/src/seed/run.js` and `backend/src/seed/aauReferenceData.js` retain the production guard (`NODE_ENV === 'production'`). Demo emails in `scenario.js` / `people.js` / `requests.js` are synthetic `@aau.edu.et` fixtures used strictly in local/test DB seeding, and `run.js` refuses to execute in production.

---

## 3. Database Migrations Added (Additive, Idempotent, & Synced)

All four schema changes are implemented idempotently in `backend/src/db/migrations.js` (executed at startup under MySQL advisory lock `GET_LOCK('aau_migrations', 60)` before Express binds its port) AND synced to both `docs/03_DATABASE_SCHEMA.sql` and `docs/03_DATABASE_SCHEMA_PROD.sql`:

1. **`U4` — `audit_counter` table:** `(ref_year INT PRIMARY KEY, last_serial INT NOT NULL)` with idempotent backfill from `audit_log` (`GREATEST(last_serial, VALUES(last_serial))`) for atomic `AUD-YYYY-NNNNNN` generation via `LAST_INSERT_ID(last_serial + 1)`.
2. **`U12` — `rate_limit_bucket` table:** `(bucket_key VARCHAR(191), window_start BIGINT, hit_count INT, expires_at DATETIME(3), PRIMARY KEY (bucket_key, window_start), INDEX idx_rlb_expires (expires_at))` used by persistent rate limiting and atomic AI quota counters (`U27`).
3. **`U8` — `completion_document.storage_driver` & `stored_object_blob` table:** Additive `VARCHAR(16) NOT NULL DEFAULT 'local'` column on `completion_document`, plus `stored_object_blob (storage_key VARCHAR(255) PRIMARY KEY, mime_type, size_bytes, payload LONGBLOB, created_at)` for `STORAGE_DRIVER=database`.
4. **`U22` — `import_batch.staged_payload`:** Additive `LONGTEXT NULL` column on `import_batch` for persistent staged import previews (cleared to `NULL` upon commit).

No destructive data migrations or column renames were introduced.

---

## 4. `U28` — Unbuilt / Deferred Features (Listed Only — Not Built)

Verified against the codebase and `docs/IMPLEMENTATION_DELTA.md` (Category D):

| Feature | Current State in Code | Dependencies / Notes |
|---|---|---|
| **Temporary Approval Delegations** (`FR-035`) | `delegation` table exists in schema; no active API/UI or approval-engine delegation lookup. | Depends on `U3` (acting assignment context), expiry handling, and audit logging. |
| **Interactive Workflow Editing** (`FR-013`, `FR-014`, `UC-28`, `UC-45`) | Versioned workflow tables, read-only list/detail (`GET /admin/workflows*`), and readiness checks (`POST /admin/workflows/versions/:workflowId/check`) exist; draft creation, stage editing, and publish API/UI are deferred. | Depends on `U16` (safe versioned startup/migration ordering). |
| **Central Records Transfer / 6 Kilo Archive** (`UI-08`, `BR-053`) | College-level `college_record` (`NEW` -> `FILED`) exists; `record_transfer` / custodian transfer workflow and screens are deferred. | Requires AAU registrar/archive approval of handover rules. |
| **Amharic & Afaan Oromoo Localization** (`FR-125`, `NFR-010`) | `i18next` and `@fontsource/noto-sans-ethiopic` are wired; `frontend/src/i18n/am.json` and `om.json` are empty and disabled ("Coming soon") in `LanguageSwitch.jsx`. Notifications, announcements, emails, and PDFs are English-only. | Depends on stable English copy and verified translations. |
| **Dedicated Kennedy Library Admin Workspace** (`UI-07`, `FR-048`) | Cross-college Library routing and dual-scope Office Queue work in the shared Office Workspace; dedicated Kennedy Library Administrator staff/scope management UI is deferred. | Depends on `U3` (scoped multi-assignment context). |
| **Automated Student Pre-Deadline Reminders & Summary PDF Reports** (`FR-122`, `BR-027`, `FR-114`) | Office overdue reminder scheduler and CSV exports exist; automated student pre-deadline reminder notifications and aggregate PDF report exports are deferred. | Depends on `U5` (outbox email reliability) and `U9` (Resend daily quota caps). |

---

## 5. `npm audit` Dependency Vulnerability Report (No Major Upgrades Applied)

Executed `npm audit` across the workspace (no packages were modified or upgraded):
- **Totals:** **17 vulnerabilities** (`3 Critical`, `6 High`, `8 Moderate`, `0 Low`).
- **16 of 17 require SemVer-MAJOR upgrades** (`isSemVerMajor: true`); only `gaxios` has a non-major fix.

| Severity | Package | Vulnerable Range | Scope | Suggested Fix (from `npm audit`) | Major Upgrade? |
|---|---|---|---|---|---|
| **CRITICAL** | `vite` | `<=6.4.5` | Dev / Build | `vitest@5.1.2` (pulls newer Vite) | Yes (major) |
| **CRITICAL** | `vitest` | `<=4.1.10` | Dev / Test only | `vitest@5.1.2` | Yes (major) |
| **CRITICAL** | `tinypool` | `<=2.1.1` | Dev / Test only | `vitest@5.1.2` | Yes (major) |
| **HIGH** | `zod` | `<4.6.6` | **Runtime (backend)** | `zod@4.6.7` | Yes (v3 -> v4 breaking schema changes) |
| **HIGH** | `react-router` | `6.0.0 - 7.18.2` | **Runtime (frontend)** | `react-router-dom@7.18.8` | Yes (v6 -> v7) |
| **HIGH** | `exceljs` | `>=1.8.0` | **Runtime (backend import)** | `exceljs@3.4.0` (downgrade) | Yes (breaking — evaluate alternative or wait for upstream fix) |
| **HIGH** | `unzipper` | `<=0.12.4` | **Runtime (via `exceljs`)** | via `exceljs` | Yes |
| **HIGH** | `jsdom` | `20.0.0 - 27.0.0` | Dev / Test only | `jsdom@31.3.0` | Yes (major) |
| **HIGH** | `parse5` | `7.0.0 - 8.1.0` | Dev / Test only | via `jsdom@31.3.0` | Yes (major) |
| **MODERATE** | `react-router-dom` | `6.0.0-alpha.0 - 7.17.0` | **Runtime (frontend)** | `react-router-dom@7.18.8` | Yes (v6 -> v7) |
| **MODERATE** | `csv-parse` | `<7.0.2` | **Runtime (backend import)** | `csv-parse@7.0.3` | Yes (major) |
| **MODERATE** | `i18next` | `<26.3.4` | **Runtime (frontend)** | `i18next@27.2.17` | Yes (major) |
| **MODERATE** | `gaxios` | `6.4.0 - 6.7.1` | **Runtime (via `google-auth-library`)** | `npm audit fix` (minor/patch) | **No** |
| **MODERATE** | `uuid` | `<11.1.1` | Runtime (via `exceljs`) | via `exceljs` | Yes |
| **MODERATE** | `esbuild` | `<=0.24.2` | Dev / Build | via `vitest@5.1.2` | Yes (major) |
| **MODERATE** | `@vitest/mocker` | `<=4.1.11` | Dev / Test only | via `vitest@5.1.2` | Yes (major) |
| **MODERATE** | `vite-node` | `<=2.2.0-beta.2` | Dev / Test only | via `vitest@5.1.2` | Yes (major) |

**Recommendation:** Approve upgrades in targeted batches (1. safe non-major `gaxios` update; 2. dev-only `vite`/`vitest`/`jsdom` upgrade; 3. runtime `react-router-dom` v7, `zod` v4, `csv-parse` v7, `i18next` v27, and `exceljs` review) rather than running `npm audit fix --force`.

---

## 6. What Could Not Be Verified Locally

1. **Real Google Identity Services (GIS) Sign-In:** Could not test live Google ID token issuance, `accounts.google.com` JWKS verification, or browser CSP interaction with the Google Sign-In iframe/script (`script-src` no longer allows `'unsafe-inline'`).
2. **Real Resend HTTPS Email Delivery & Svix Webhooks:** All automated tests used `EMAIL_MODE=console` and mocked HTTP/Svix payloads; live Resend API sending, bounce/complaint suppression webhooks, and daily 100-email quota behavior on `web-cms.app` were not exercised.
3. **Deployed Railway S3 Bucket / Persistent Volume Storage:** `STORAGE_DRIVER=s3` was verified with mocked S3 clients and `STORAGE_DRIVER=local` + `STORAGE_DRIVER=database` were verified locally; real Railway S3 credentials, bucket permissions, and cross-redeploy persistence on Railway were not run.
4. **Live Gemini File Search API Calls:** AI assistant grounding (`U6`) and atomic quota / PII refusal (`U27`) were verified against mocked Gemini responses; real Gemini File Search grounding chunks and token quotas were not called.
5. **GitHub Actions CI Execution:** `.github/workflows/ci.yml` was added (`U23`) and its exact commands were verified locally against Docker MySQL 8, but it has not yet run on GitHub's hosted Ubuntu runner (since nothing was pushed).
6. **Interactive Browser Visual / Responsive / Load / Penetration Testing:** Frontend behavior was verified with Vitest + React Testing Library + Vite production build (`npm run build`), not in a live Chromium browser against the running Railway production service, and no k6/JMeter load test or external penetration test was run.

---

## 7. Manual Verification Checklist for Owner (Before & After Deploy)

### Before Merging / Deploying to Railway
- [ ] **Take a Railway MySQL backup** (`npm run db:backup` or `mysqldump --single-transaction --triggers --routines`) before deploying the 4 new additive migrations (`audit_counter`, `rate_limit_bucket`, `stored_object_blob` + `completion_document.storage_driver`, `import_batch.staged_payload`).
- [ ] **Check `PERMISSIONS_ENFORCEMENT` on Railway (`U10`):** Confirm whether you want Railway to run in `database` mode (the new default) or temporarily set `PERMISSIONS_ENFORCEMENT=legacy` for an instant rollback toggle.
- [ ] **Review `npm audit` report (Section 5)** and decide which dependency upgrades to schedule in a follow-up PR.

### After Deploying to `https://web-cms.app`
- [ ] **Boot Logs & Health (`U16`, `U10`, `U9`):** Confirm Railway deploy logs show startup migrations completing under `aau_migrations` lock before `AAU Clearance API started`, with `permissionsEnforcement: "database"` (or your chosen mode), and `GET https://web-cms.app/api/v1/health` returns `200 { status: "ok", database: "up" }`.
- [ ] **CSP & Google Sign-In (`U12`):** Open `https://web-cms.app/login` in light and dark mode with browser DevTools Console open. Verify zero CSP errors, zero light/dark theme flicker (`theme-init.js` loads with 200), and real `@aau.edu.et` Google sign-in succeeds for System Admin, College Admin, Officer, and Student.
- [ ] **Active Office Switcher (`U3`):** Sign in with an officer assigned to 2 active offices; confirm the Header office switcher switches active office queue and permissions cleanly.
- [ ] **Lost-ID Police Receipt Upload & Correction Flow (`U1`, `U2`, `U11`, `U20`):** As Student, start a Lost-ID request, upload a valid JPEG/PNG/PDF police receipt (and confirm an invalid spoofed file is rejected `415` and >limit file is rejected `413`), have Campus Police return it, and confirm the inline police receipt upload form works on the correction screen.
- [ ] **Approval -> Email Outbox -> Real Resend Delivery (`U5`, `U9`):** Approve a clearance task and confirm the HTTP response returns immediately (not blocked on email), the notification appears in-app, and the real Resend email arrives with a provider message ID in `email_delivery_log`.
- [ ] **Completion PDF, Deployed Storage & Public QR Verify (`U8`, `U13`, `U17`):** Complete a request, download the completion PDF, scan/open `/verify/<qrToken>` (confirm `HASH_OK` -> verified), redeploy or verify storage persistence under the active `STORAGE_DRIVER`, and run `POST /api/v1/admin/storage/cleanup-orphans?dryRun=true` as System Admin to confirm zero live files are flagged as orphans.
- [ ] **Session Revocation (`U15`, `N6`):** Sign in on two devices, revoke one session from Security -> Active Sessions, and verify the revoked device immediately gets `401 SESSION_REVOKED` on its next request.
- [ ] **CSV Export Safety (`U7`):** Export Users or Audit Log CSV and open in Excel/Sheets to confirm clean rendering with no formula execution.
- [ ] **Backup & Restore Rehearsal (`U24`):** Schedule `npm run db:backup` on a team workstation (with `BACKUP_PASSPHRASE`) and rehearse `npm run db:restore` into local Docker MySQL monthly.

---

## 8. Bulk Import Hardening, Sample CSVs, & Office Import Design Notes

### Import Order (Synthetic Sample CSVs in `docs/upgrade/import-samples/`)
1. **Colleges** (`POST /api/v1/admin/imports`, `dataset=COLLEGES`): `docs/upgrade/import-samples/1-colleges.csv`
2. **Departments** (`POST /api/v1/admin/imports`, `dataset=DEPARTMENTS`): `docs/upgrade/import-samples/2-departments.csv`
3. **Programs** (`POST /api/v1/admin/imports`, `dataset=PROGRAMS`): `docs/upgrade/import-samples/3-programs.csv`
4. **Offices** (created manually in Office Management until office import is built — required before importing officers)
5. **Students** (`POST /api/v1/admin/imports`, `dataset=STUDENTS` OR `POST /api/v1/admin/users/import/validate`): `docs/upgrade/import-samples/4-students.csv`
6. **Officers** (`POST /api/v1/admin/users/import/validate` + `/commit`): `docs/upgrade/import-samples/5-officers.csv`

*(All endpoints above accept both `.csv` and `.xlsx`; commit step is `POST .../commit`.)*

### What Office Import Would Need (Not Built Yet)
- **Dataset & Schema:** Add `OFFICES` to `import_batch.dataset` enum (additive migration + schema sync) and accept columns: `college_code`, `office_type_code`, `department_name` (required when `office_type.is_department_scoped = 1`, blank otherwise), `title_en`, `scope_type` (`COLLEGE` or `CROSS_COLLEGE`), `effective_from`, `is_locked_by_admin`.
- **Referential & Business Validation:**
  - Verify `office_type_code` exists in `office_type` (never auto-create office types).
  - Verify `college_code` exists for `COLLEGE` scope (and is blank for `CROSS_COLLEGE` scope).
  - Verify `department_name` exists in that college when `is_department_scoped = 1`, and reject non-empty `department_name` on non-department-scoped office types.
  - Enforce `assertUniqueOfficeTitle` (no duplicate active title within the same college/office type/department) and intra-file deduplication.
- **Idempotency & Safety:** On re-import, match on `(college_id, office_type_id, department_id, title_en)` to update metadata (`effective_from`, `status = 'ACTIVE'`) without creating duplicate offices; never deactivate an office with open `PENDING`/`WAITING` tasks (`OFFICE_HAS_OPEN_TASKS`); never allow a College Admin to run bulk imports (System Admin only); write an `OFFICE_IMPORT_COMMITTED` audit entry.
