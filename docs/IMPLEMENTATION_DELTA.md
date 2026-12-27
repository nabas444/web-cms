# Implementation Delta: AAU Clearance Management System

Evidence-based comparison between the original Industrial Project I documentation (`docs/AAU_Clearance_Management_System_Industrial_Project_I_Final (4).docx`) and the built application codebase as of commit `6a9b151` (`main`).

## 1. Summary

### Counts per category

| Category | Meaning | Count | Documented IDs covered |
| --- | --- | ---: | ---: |
| **A** | Implemented as documented | 170 items | 170 (FR/NFR/BR/UC/UI) |
| **B** | Implemented differently | 18 findings | 65 |
| **C** | New (not in the documentation) | 14 findings | 0 (net-new capabilities) |
| **D** | Documented but not implemented | 10 findings | 42 |
| **E** | Technology and deployment differences | 5 findings | 0 (§1.5 / §1.9 / §1.9.4) |
| **F** | Deliberate restrictions added | 8 findings | 8 |
| **Total** | **All B–F findings / all 285 active documented IDs** | **55 findings (B–F)** | **285 / 285 (100% partition)** |

### Ten most important changes in plain language

1. **Single-origin Railway deployment replaces Vercel + Railway:** The built React app is served directly by the Railway Express service on `https://web-cms.app` alongside Railway MySQL 8. There is no Vercel deployment.
2. **Role permissions are now database-driven and editable (live in `database` mode):** System Administrators can view, edit, and reset 33 active permissions across 16 roles on `/admin/roles`, protected by optimistic concurrency, acting-role-only evaluation, 7 permanent core locks, and active-workflow/open-task strand guards.
3. **Authority boundaries tightened around accounts, offices, and audit:** Only System Administrators can create, import, edit, suspend, remove, or restore user accounts; global audit access is restricted to System Administrators only (`/college/audit` returns 403); and College Administrators cannot override offices locked or deactivated by a System Administrator.
4. **New College-to-System-Admin Governance Proposals & Student Reports inbox:** College Administrators submit own-college officer deactivation proposals, office deactivation proposals, and student reports to a shared System Admin inbox (`/admin/proposals`), with database-enforced uniqueness of one pending proposal per target.
5. **Server-side Active Sessions and universal "My Activity" log:** Every signed-in user can view active devices (seeing their own full IP address) and sign out other devices, and every role has a strictly self-scoped `/my-activity` page while the global audit log masks IPs and stores only parsed browser+OS summaries.
6. **Resend HTTPS email pipeline with quotas, bounce/complaint webhooks, and metadata-only logs:** Production requires Resend over HTTPS (`web-cms.app`), restricts recipients strictly to `@aau.edu.et`, logs metadata only (no message bodies), queues mail past daily/monthly limits, and auto-suppresses bounced or complained accounts via a signed, deduplicated Svix webhook.
7. **Completion happens immediately on Registrar approval, and Public QR verification shows student name and office approvals:** Removing the doc contradiction between UC-19/UC-24 and BR-053, Registrar approval immediately marks requests `COMPLETED` and generates the PDF; College Admin marks them `FILED`. Public QR verification also returns the student name, approval marks, and PDF hash integrity.
8. **Universal profile photos with Sharp WebP resizing and pluggable S3/local storage:** Every role can upload, replace, or remove a profile photo (resized to 512×512 WebP < 300 KB) behind a 3-driver storage adapter (`local` Railway Volume currently active; private S3 bucket driver ready), plus System Admin storage usage and orphan cleanup.
9. **New Academic Structure module, Bulk XLSX/CSV User Import, and richer UX:** Adds full AAU academic hierarchy management (12 new reference/unit tables), read-only College People and Academic Structure views, clickable KPI cards, aggregate-only Completed Clearances Summary (`/admin/clearance-summary`), immediate-read notification bell, dark mode, and hover-expandable collapsible sidebar groups.
10. **Several documented Phase 2 modules remain deferred:** Central undergraduate record handover and 6 Kilo archive (`UI-08`), temporary approval delegations (`FR-035`), dedicated Kennedy Library Admin UI (`UI-07`), interactive workflow-stage and cross-college scope editors, Amharic/Afaan Oromoo translations, automated daily backup jobs, and automated student pre-deadline reminders are not yet built.

## 2. Method and sources

- **Original documentation read:** Extracted full XML text and tables from `docs/AAU_Clearance_Management_System_Industrial_Project_I_Final (4).docx` (1,863 lines, 195 headings, 49 embedded media diagrams). Read in full: Chapter 1.5–1.14 (feasibility, tools/technologies, deployment §1.9.4, scope §1.10, risks, assumptions, WBS, schedule), Chapter 2.3 (all 135 Functional Requirements `FR-001`–`FR-135` and all 13 Non-Functional Requirements `NFR-001`–`NFR-013`), Chapter 3 (all 10 Interfaces `UI-01`–`UI-10`, all 77 Business Rules `BR-001`–`BR-077`, Actor Catalogue, all 50 active Use Cases `UC-01`–`UC-52` including `UC-21a`/`UC-21b`, noting that `UC-41`, `UC-46`, `UC-47`, and `UC-48` are marked intentionally unused in §3.2.5, all 36 Class Descriptions, ERD cardinalities Table 3.5, Module Mapping Table 3.6, Sequence list, UI Prototyping), Chapter 4 (Conclusion), and Appendices A–D.
- **Parts not read word-for-word:** Background/PIECES historical problem narrative in Sections 1.1–1.4 and 2.1–2.2.4, the References bibliography, and the 49 embedded raster diagram images inside the `.docx` (captions and accompanying text were read).
- **Repository inspected:** Full codebase across `backend/src/` (208 route handlers across 18 route modules, 18 core services, 5 background jobs, 4 migration modules), `frontend/src/` (all routes in `routes.jsx`, app shell, design system, i18n JSON files, and feature pages), `docs/03_DATABASE_SCHEMA.sql` (60 base tables, 1 view, 25 triggers) plus `referenceSchemaMigrations.js` (12 additional academic/reference tables = 72 physical tables total), `docs/04_openapi.yaml`, `docs/PROGRESS.md`, and complete git history from `7f44143` (Initial project import) through `6a9b151` (`Merge fix/sidebar-hover-expand into main`, 62 commits).
- **Verification limits (what could not be verified from code alone):** Live production Railway environment variable values (not inspected or printed for secret safety), formal 50-user load testing (`NFR-003`), multi-week production uptime logs (`NFR-004`), manual screen-reader/NVDA/TalkBack walkthroughs and 5-student timed usability trials (`NFR-002`), and Railway managed backup retention configuration (`NFR-011`).

## 3. Category A — Implemented as documented

All 170 documented items below match the original specification in the built codebase (every remaining documented item appears in Categories B, D, or F).

| ID | One-line summary | Code evidence |
| --- | --- | --- |
| FR-001 | University Account Sign-in | `backend/src/services/googleVerifier.js`, `backend/src/modules/auth/service.js`, `docs/03_DATABASE_SCHEMA.sql` |
| FR-002 | No Local Passwords | `backend/src/services/googleVerifier.js`, `backend/src/modules/auth/service.js`, `docs/03_DATABASE_SCHEMA.sql` |
| FR-004 | Role, College and Office Assignment | `backend/src/modules/admin/usersService.js`, `backend/src/modules/admin/routes.js` |
| FR-005 | Account Activation and Deactivation | `backend/src/modules/admin/usersService.js`, `backend/src/modules/admin/routes.js` |
| FR-006 | Permission Enforcement | `backend/src/middleware/session.js`, `backend/src/middleware/requirePermission.js`, `backend/src/services/sessionService.js` |
| FR-007 | Secure Session Handling | `backend/src/middleware/session.js`, `backend/src/middleware/requirePermission.js`, `backend/src/services/sessionService.js` |
| FR-009 | College Management | `backend/src/modules/admin/service.js`, `backend/src/modules/admin/academicStructureService.js` |
| FR-010 | College Administrator Accounts | `backend/src/modules/admin/service.js`, `backend/src/modules/admin/academicStructureService.js` |
| FR-017 | Separation from Clearance Decisions | `backend/src/modules/office/routes.js`, `backend/src/services/permissionCatalog.js` |
| FR-018 | College Profile Management | `backend/src/modules/college/service.js`, `frontend/src/features/college-admin/CollegeSettingsPage.jsx` |
| FR-022 | College-Wide Request Monitoring | `backend/src/modules/college/service.js`, `frontend/src/features/college-admin/CollegeDashboardPage.jsx`, `frontend/src/features/college-admin/CollegeRequestsPage.jsx` |
| FR-023 | Office Performance Monitoring | `backend/src/modules/college/service.js`, `frontend/src/features/college-admin/CollegeDashboardPage.jsx`, `frontend/src/features/college-admin/CollegeRequestsPage.jsx` |
| FR-024 | College-Level Configuration | `backend/src/modules/college/service.js`, `frontend/src/features/college-admin/CollegeSettingsPage.jsx` |
| FR-028 | Office Task Queue | `backend/src/modules/office/service.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js` |
| FR-029 | Scoped Visibility | `backend/src/modules/office/service.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js` |
| FR-030 | Task Approval | `backend/src/modules/office/service.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js` |
| FR-031 | Return with Reason | `backend/src/modules/office/service.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js` |
| FR-032 | Authority Check | `backend/src/modules/office/service.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js` |
| FR-033 | Sequential Routing | `backend/src/modules/office/service.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js` |
| FR-034 | Reminder | `backend/src/jobs/reminderJob.js`, `backend/src/engine/deadlines.js` |
| FR-036 | Escalation | `backend/src/jobs/reminderJob.js`, `backend/src/engine/deadlines.js` |
| FR-037 | No Automatic Approval | `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| FR-038 | Registrar Office as Operational Office | `backend/src/engine/taskLifecycle.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| FR-039 | Registrar Prior-Approval Check | `backend/src/engine/taskLifecycle.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| FR-040 | Registrar Return of Incomplete Requests | `backend/src/engine/taskLifecycle.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| FR-042 | Role Separation | `backend/src/engine/taskLifecycle.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| FR-043 | College Library Offices | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-044 | Local Library Routing | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-045 | Cross-College Library Routing | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-046 | Restricted Library Scope | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-047 | Ownership Retention | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-051 | Undergraduate Submission and Validation | `backend/src/engine/index.js`, `backend/src/engine/conditions.js`, `backend/src/engine/fieldValidation.js` |
| FR-053 | Conditional Financial Step | `backend/src/engine/index.js`, `backend/src/engine/conditions.js`, `backend/src/engine/fieldValidation.js` |
| FR-055 | Evening Submission | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-056 | Evening Routing | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-057 | Evening Completion | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-058 | Graduate Submission | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-059 | Graduate Routing | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-060 | Graduate Completion | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-061 | Lost ID Submission | `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| FR-063 | Payment 1 Evidence | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-064 | Campus Police Verification | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-065 | Payment 2 Instructions | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-066 | Payment 2 Evidence | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-067 | Registrar Verification of Payment 2 | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-068 | Separate Payment Records | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-069 | Payment Independence | `backend/src/engine/payments.js`, `backend/src/modules/office/service.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`) |
| FR-071 | Evidence Version History | `backend/src/services/fileStorage.js`, `backend/src/modules/requests/service.js` |
| FR-072 | Available Forms | `backend/src/modules/forms/service.js`, `backend/src/modules/requests/service.js`, `frontend/src/features/student/RequestDetailPage.jsx` |
| FR-073 | Supporting Document Upload | `backend/src/services/fileStorage.js`, `backend/src/modules/requests/service.js` |
| FR-074 | Status Tracking | `backend/src/modules/forms/service.js`, `backend/src/modules/requests/service.js`, `frontend/src/features/student/RequestDetailPage.jsx` |
| FR-075 | Return Explanation | `backend/src/modules/forms/service.js`, `backend/src/modules/requests/service.js`, `frontend/src/features/student/RequestDetailPage.jsx` |
| FR-078 | Completed Document Access | `backend/src/modules/requests/routes.js`, `backend/src/modules/requests/service.js` |
| FR-079 | Own-Data Restriction | `backend/src/modules/requests/routes.js`, `backend/src/modules/requests/service.js` |
| FR-080 | No Gate Guard Accounts | `backend/src/modules/requests/service.js` (`getGateView`), `frontend/src/features/student/GateDisplayPage.jsx`, `docs/03_DATABASE_SCHEMA.sql` |
| FR-081 | Student-Displayed Request Information | `backend/src/modules/requests/service.js` (`getGateView`), `frontend/src/features/student/GateDisplayPage.jsx`, `docs/03_DATABASE_SCHEMA.sql` |
| FR-082 | Minimum Information Rule | `backend/src/modules/requests/service.js` (`getGateView`), `frontend/src/features/student/GateDisplayPage.jsx`, `docs/03_DATABASE_SCHEMA.sql` |
| FR-083 | Gate Check Has No System Effect | `backend/src/modules/requests/service.js` (`getGateView`), `frontend/src/features/student/GateDisplayPage.jsx`, `docs/03_DATABASE_SCHEMA.sql` |
| FR-093 | Submission and Assignment Notifications | `backend/src/services/notificationService.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| FR-094 | Approval Notification | `backend/src/services/notificationService.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| FR-095 | Return and Resubmission Notifications | `backend/src/services/notificationService.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| FR-096 | Completion Notification | `backend/src/services/notificationService.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| FR-097 | Administrative Notifications | `backend/src/services/notificationService.js`, `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| FR-099 | Upload Validation | `backend/src/middleware/upload.js`, `backend/src/modules/files/service.js` |
| FR-100 | Receipt Storage and Access | `backend/src/middleware/upload.js`, `backend/src/modules/files/service.js` |
| FR-101 | Supporting Document Access | `backend/src/middleware/upload.js`, `backend/src/modules/files/service.js` |
| FR-103 | Download | `backend/src/services/pdfService.js`, `backend/src/modules/requests/service.js`, `backend/src/modules/office/service.js` |
| FR-104 | Tamper Evidence | `backend/src/services/pdfService.js`, `backend/src/modules/requests/service.js`, `backend/src/modules/office/service.js` |
| FR-106 | Record Cross-Check | `backend/src/services/pdfService.js`, `backend/src/modules/requests/service.js`, `backend/src/modules/office/service.js` |
| FR-107 | Document History | `backend/src/services/pdfService.js`, `backend/src/modules/requests/service.js`, `backend/src/modules/office/service.js` |
| FR-108 | Action Tracking | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_audit_log_bu`, `trg_audit_log_bd`) |
| FR-109 | Approval and Return Records | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_audit_log_bu`, `trg_audit_log_bd`) |
| FR-110 | Payment Verification Records | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_audit_log_bu`, `trg_audit_log_bd`) |
| FR-111 | Handover Records | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_audit_log_bu`, `trg_audit_log_bd`) |
| FR-112 | Audit Protection | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_audit_log_bu`, `trg_audit_log_bd`) |
| FR-116 | Request Monitoring | `backend/src/modules/college/service.js`, `backend/src/modules/admin/service.js` |
| FR-117 | Stable Role Identifiers | `backend/src/services/displayTitles.js`, `backend/src/modules/admin/service.js`, `frontend/src/features/system-admin/AdminManagementPages.jsx` |
| FR-118 | Configurable Display Titles | `backend/src/services/displayTitles.js`, `backend/src/modules/admin/service.js`, `frontend/src/features/system-admin/AdminManagementPages.jsx` |
| FR-119 | Title Change Neutrality | `backend/src/services/displayTitles.js`, `backend/src/modules/admin/service.js`, `frontend/src/features/system-admin/AdminManagementPages.jsx` |
| FR-120 | Title Audit | `backend/src/services/displayTitles.js`, `backend/src/modules/admin/service.js`, `frontend/src/features/system-admin/AdminManagementPages.jsx` |
| FR-126 | Assistant Access | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-127 | Question and Conversation | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-128 | Source-Based Answer | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-130 | Informational Role Only | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-131 | Limits and Unavailability | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-133 | Indexing Status and Availability | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-134 | Versioning and Retirement | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| FR-135 | Usage Monitoring | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js` |
| NFR-006 | Scalability: NFR-006.1 The system shall support additional colleges, offices, routes and workflow configurations through configuration. NFR-006.2 The sys… | `docs/03_DATABASE_SCHEMA.sql`, `backend/src/modules/admin/academicStructureService.js`, `backend/src/modules/admin/officeService.js` |
| NFR-008 | Data integrity: NFR-008.1 Institutional data shall be maintained only by authorized administrators. NFR-008.2 A request status shall be consistent with its … | `docs/03_DATABASE_SCHEMA.sql` (FKs & triggers), `backend/src/services/pdfService.js` |
| NFR-009 | Auditability and accountability: NFR-009.1 Every status change, approval, return, delegation, payment verification, role change, title change and handover shall have an audi… | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_audit_log_bu`, `trg_audit_log_bd`) |
| NFR-012 | AI Clearance Assistant: NFR-012.1 At least 95% of answers within 15 seconds under normal load (proposed target). NFR-012.2 A failure of the assistant or the Gemini … | `backend/src/services/geminiService.js`, `backend/src/modules/ai/studentService.js`, `frontend/src/features/ai-assistant/AiAssistantPanel.jsx` |
| BR-001 | University account sign-in | `backend/src/services/googleVerifier.js`, `backend/src/middleware/session.js`, `backend/src/middleware/requirePermission.js` |
| BR-002 | Role- and scope-based access | `backend/src/services/googleVerifier.js`, `backend/src/middleware/session.js`, `backend/src/middleware/requirePermission.js` |
| BR-003 | Session security | `backend/src/services/googleVerifier.js`, `backend/src/middleware/session.js`, `backend/src/middleware/requirePermission.js` |
| BR-004 | Stable role identifiers | `backend/src/services/displayTitles.js`, `docs/03_DATABASE_SCHEMA.sql` |
| BR-005 | Gate Guards are not system users | `backend/src/config/constants.js`, `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-006 | No automatic approval | `backend/src/engine/taskLifecycle.js`, `backend/src/jobs/reminderJob.js` |
| BR-008 | College Administrator per college | `backend/src/config/constants.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| BR-010 | Officer authority limit | `backend/src/config/constants.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| BR-011 | Registrar Office is operational | `backend/src/config/constants.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| BR-012 | College Administrator is not the Registrar Office | `backend/src/config/constants.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_role_assignment_bi`) |
| BR-015 | Form-specific routes | `backend/src/db/coreFormCatalogMigration.js`, `backend/src/engine/conditions.js` |
| BR-016 | Conditional Financial Services | `backend/src/db/coreFormCatalogMigration.js`, `backend/src/engine/conditions.js` |
| BR-017 | Lost ID route exclusions | `backend/src/db/coreFormCatalogMigration.js`, `backend/src/engine/conditions.js` |
| BR-020 | Absent approvers | `backend/src/jobs/reminderJob.js`, `backend/src/engine/deadlines.js` |
| BR-023 | Mandatory content | `backend/src/engine/fieldValidation.js`, `backend/src/middleware/upload.js`, `backend/src/modules/files/service.js` |
| BR-024 | Request ownership | `backend/src/engine/fieldValidation.js`, `backend/src/middleware/upload.js`, `backend/src/modules/files/service.js` |
| BR-025 | Upload rules | `backend/src/engine/fieldValidation.js`, `backend/src/middleware/upload.js`, `backend/src/modules/files/service.js` |
| BR-028 | Sequential progression | `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js`, `backend/src/services/fileStorage.js` |
| BR-029 | Mandatory return reason | `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js`, `backend/src/services/fileStorage.js` |
| BR-030 | Visibility of earlier offices | `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js`, `backend/src/services/fileStorage.js` |
| BR-031 | Correction by the student | `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js`, `backend/src/services/fileStorage.js` |
| BR-032 | Resume at the same office | `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js`, `backend/src/services/fileStorage.js` |
| BR-033 | Version history | `backend/src/engine/taskLifecycle.js`, `backend/src/engine/transitions.js`, `backend/src/services/fileStorage.js` |
| BR-034 | College Library Offices | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| BR-035 | Kennedy dual function | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| BR-036 | Designated cross-college tasks | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| BR-037 | Kennedy scope limit | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| BR-038 | Library as manual office | `backend/src/engine/routeResolver.js`, `backend/src/db/coreFormCatalogMigration.js` |
| BR-039 | Two separate payments | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-040 | Payment 1 is external | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-041 | Campus Police verifies Payment 1 | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-042 | Payment 2 instructions | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-043 | Registrar verifies Payment 2 | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-044 | Transaction ID placement | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-045 | Independent verification | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-046 | No gateway, no automatic check | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-047 | Amounts and recipients | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-049 | Gate check is outside the system | `backend/src/engine/payments.js`, `docs/03_DATABASE_SCHEMA.sql` (`trg_payment_verification_bi`), `frontend/src/features/student/GateDisplayPage.jsx` |
| BR-050 | Registrar checks prior approvals | `backend/src/engine/taskLifecycle.js`, `backend/src/modules/office/service.js` |
| BR-062 | Document integrity | `backend/src/services/pdfService.js`, `backend/src/modules/public/routes.js` |
| BR-063 | Legal acceptance | `backend/src/services/pdfService.js`, `backend/src/modules/public/routes.js` |
| BR-065 | Timeliness | `backend/src/services/emailDeliveryService.js`, `backend/src/services/notificationService.js` |
| BR-067 | Audit trail | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (append-only triggers), `backend/src/modules/office/service.js` |
| BR-068 | Immutable audit | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (append-only triggers), `backend/src/modules/office/service.js` |
| BR-069 | Data minimization | `backend/src/services/auditService.js`, `docs/03_DATABASE_SCHEMA.sql` (append-only triggers), `backend/src/modules/office/service.js` |
| BR-072 | Informational assistant only | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js` |
| BR-073 | Official sources only | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js` |
| BR-074 | No student data to the AI service | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js` |
| BR-075 | Knowledge and records kept apart | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js` |
| BR-076 | Access, retention and usage | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js` |
| BR-077 | Knowledge document governance | `backend/src/modules/ai/studentService.js`, `backend/src/modules/ai/adminService.js`, `backend/src/services/geminiService.js` |
| UC-01 | Authenticate User | `backend/src/modules/auth/routes.js`, `backend/src/modules/auth/service.js`, `frontend/src/auth/SignInPage.jsx` |
| UC-03 | Manage Colleges | `backend/src/modules/admin/service.js`, `frontend/src/features/system-admin/AdminCollegesPage.jsx` |
| UC-05 | Submit Undergraduate Clearance | `backend/src/modules/requests/routes.js`, `backend/src/engine/index.js`, `frontend/src/features/student/RequestStep1Page.jsx` |
| UC-06 | Submit Evening Clearance | `backend/src/modules/requests/routes.js`, `backend/src/engine/index.js`, `frontend/src/features/student/RequestStep1Page.jsx` |
| UC-07 | Submit Graduate Clearance | `backend/src/modules/requests/routes.js`, `backend/src/engine/index.js`, `frontend/src/features/student/RequestStep1Page.jsx` |
| UC-08 | Submit Lost ID Request | `backend/src/modules/requests/routes.js`, `backend/src/engine/index.js`, `frontend/src/features/student/RequestStep1Page.jsx` |
| UC-09 | Upload Supporting Documents | `backend/src/modules/requests/service.js`, `backend/src/engine/payments.js`, `frontend/src/features/student/PaymentEvidencePage.jsx` |
| UC-10 | Upload Payment Receipts | `backend/src/modules/requests/service.js`, `backend/src/engine/payments.js`, `frontend/src/features/student/PaymentEvidencePage.jsx` |
| UC-11 | Submit Transaction ID | `backend/src/modules/requests/service.js`, `backend/src/engine/payments.js`, `frontend/src/features/student/PaymentEvidencePage.jsx` |
| UC-12 | View Clearance Status | `backend/src/modules/requests/service.js`, `frontend/src/features/student/RequestDetailPage.jsx` |
| UC-13 | Review Assigned Office Task | `backend/src/modules/office/routes.js`, `backend/src/modules/office/service.js`, `frontend/src/features/office/TaskReviewPage.jsx` |
| UC-14 | Approve Office Task | `backend/src/modules/office/routes.js`, `backend/src/modules/office/service.js`, `frontend/src/features/office/TaskReviewPage.jsx` |
| UC-15 | Return Request for Correction | `backend/src/modules/office/routes.js`, `backend/src/modules/office/service.js`, `frontend/src/features/office/TaskReviewPage.jsx` |
| UC-17 | Verify Woreda/Sub-city Police Receipt | `backend/src/modules/office/service.js`, `backend/src/engine/payments.js` |
| UC-18 | Verify ID Replacement Payment | `backend/src/modules/office/service.js`, `backend/src/engine/payments.js` |
| UC-21 | Process Kennedy Library Tasks | `backend/src/engine/routeResolver.js`, `backend/src/modules/office/service.js`, `frontend/src/features/office/OfficeQueuePage.jsx` |
| UC-21a | Kennedy Library handles local Library tasks for 6 Kilo students | `backend/src/engine/routeResolver.js`, `backend/src/modules/office/service.js`, `frontend/src/features/office/OfficeQueuePage.jsx` |
| UC-21b | Kennedy Library handles designated Graduate and Lost ID Library tasks for all colleges | `backend/src/engine/routeResolver.js`, `backend/src/modules/office/service.js`, `frontend/src/features/office/OfficeQueuePage.jsx` |
| UC-35 | Display Status for Gate Inspection | `backend/src/modules/requests/service.js`, `frontend/src/features/student/GateDisplayPage.jsx` |
| UC-39 | Monitor College Requests | `backend/src/modules/college/service.js`, `frontend/src/features/college-admin/CollegeRequestsPage.jsx`, `frontend/src/features/college-admin/CollegeOverduePage.jsx` |
| UC-40 | Assign and Monitor Office Tasks | `backend/src/modules/college/service.js`, `frontend/src/features/college-admin/CollegeRequestsPage.jsx`, `frontend/src/features/college-admin/CollegeOverduePage.jsx` |
| UC-43 | View Announcements and Deadlines | `backend/src/modules/announcements/routes.js`, `frontend/src/features/shared/AnnouncementsPage.jsx` |
| UC-44 | Check Preceding Office Approvals | `backend/src/engine/taskLifecycle.js`, `backend/src/modules/office/service.js` |
| UC-50 | Ask the AI Clearance Assistant | `backend/src/modules/ai/studentRoutes.js`, `backend/src/modules/ai/studentService.js`, `frontend/src/features/ai-assistant/AiAssistantPanel.jsx` |
| UC-52 | Manage AI Knowledge Documents | `backend/src/modules/ai/adminRoutes.js`, `backend/src/modules/ai/adminService.js`, `frontend/src/features/system-admin/AiKnowledgePage.jsx` |
| UI-09 | Public QR Verification Interface (Any person holding a completion document) | `frontend/src/features/public/VerifyPage.jsx`, `backend/src/modules/public/routes.js` |
| UI-10 | AI Clearance Assistant (panel in the Student Portal) (Student) | `frontend/src/features/ai-assistant/AiAssistantPanel.jsx`, `backend/src/modules/ai/studentRoutes.js` |

## 4. Category B — Implemented differently

### Request completion triggers immediately on Registrar approval rather than after College Admin review
- Category: B
- Status: Live on production
- Documentation reference: FR-025, FR-041, FR-054, FR-070, BR-051, BR-052, BR-053, UC-19, UC-20, UC-24, UC-38
- What the documentation says: UC-19 and UC-20 state that Registrar approval sets a request to REGISTRAR_APPROVED and forwards it to the College Administrator, and UC-24 states that the PDF is generated after college-level handling finishes (contradicting BR-053, which states completion happens when all route offices approve).
- What the system does: As soon as the Registrar Officer approves the final stage, the workflow engine sets the request status to COMPLETED, generates the completion PDF, SHA-256 hash, and QR token immediately, notifies the student and College Administrator, and inserts a college_record row with custody_status = NEW. The College Administrator views completed records and marks them FILED without any intermediate approval step or status.
- Evidence: `backend/src/engine/completion.js`, `backend/src/modules/office/service.js`, `backend/src/modules/college/service.js`, `backend/src/modules/college/routes.js`, `docs/03_DATABASE_SCHEMA.sql`, commit 3a4b347
- Roles affected: Student, Officer (Registrar), College Admin
- Proposed documentation wording: The system shall mark a clearance request COMPLETED, generate its completion PDF and QR verification record, and create a college record with custody status NEW immediately upon final Registrar Office approval. The College Administrator shall receive the completed record for monitoring and filing and shall not hold an approval step on the request.
- Needs new/updated items: Update FR-025, FR-041, FR-054, FR-070, BR-051 to BR-053, UC-19, UC-20, UC-24, UC-38, and Figure 3.25 sequence diagram

### Public QR verification page displays student name, office approval list, and hash check, and does not log lookup audits
- Category: B
- Status: Live on production
- Documentation reference: FR-105, BR-060, UC-25
- What the documentation says: The public verification page shows only the reference number, form type and official form number, completion date, and "valid" (with no personal data), and records a last-checked timestamp and audit entry on lookup.
- What the system does: GET /api/v1/public/verify/:qrToken (rate-limited to 30 requests/minute/IP, centered card layout at /verify and /verify/:qrToken) verifies the stored PDF SHA-256 hash (returning HASH_OK or HASH_MISMATCH) and returns referenceNo, formName, formNoLabel, studentName, completedAt, and the approvals list (office titles, approver names, dates). It does not expose student ID number, phone, photo, or notes, and does not write a last-checked timestamp or audit entry.
- Evidence: `backend/src/modules/public/routes.js`, `backend/src/services/pdfService.js`, `frontend/src/features/public/VerifyPage.jsx`, commit 108917f
- Roles affected: Public user (unauthenticated)
- Proposed documentation wording: The system shall provide a public, rate-limited verification page opened from the completion QR code that verifies the stored PDF hash and displays the completion reference, form type and form number, student full name, completion date, office approval summary, and integrity status, while excluding student ID numbers, contact details, photos, and internal remarks.
- Needs new/updated items: Update FR-105, BR-060, UC-25, and QRVerificationRecord class description (also see Open Question 1)

### Student academic context is locked from student_profile and form eligibility is enforced server-side
- Category: B
- Status: Live on production
- Documentation reference: FR-050, BR-021, BR-022, UC-42
- What the documentation says: The student selects academic calendar, college, program, and modality (across seven AAU modalities) from searchable dropdowns; the system suggests a form and lets the student switch freely to another form.
- What the system does: Academic context (college, department, program, level, modality, student ID, sponsorship status) is prefilled from the student_profile table and locked against student editing (RECORD-sourced fields are stripped on draft save). The student chooses from eligible clearance forms: the clearance form matching their enrolled level and modality (REGULAR or EVENING on student_profile, alongside a richer ref_delivery_modality lookup taxonomy) plus Lost Student ID. Attempting to start an ineligible form returns 403/409 NOT_ELIGIBLE_FOR_FORM.
- Evidence: `backend/src/modules/requests/service.js`, `backend/src/modules/forms/service.js`, `backend/src/engine/index.js`, `frontend/src/features/student/ChooseFormPage.jsx`, `frontend/src/features/student/RequestStep1Page.jsx`
- Roles affected: Student
- Proposed documentation wording: The system shall prefill a student request from the student academic directory record, prevent students from altering institutional identity or enrollment fields, and restrict form creation to clearance types matching the student enrolled level and modality together with Lost Student ID replacement.
- Needs new/updated items: Update FR-050, BR-021, BR-022, UC-42, and StudentProfile class description

### Profile photo upload works for all roles with automatic resizing, deletion on replace, and broader role-scoped avatar visibility
- Category: B
- Status: Live on production
- Documentation reference: FR-008, FR-113, BR-048, UC-36
- What the documentation says: Each authenticated user has a profile page to update photo and details; replaced files are kept as versions; Campus Police views of student photos are logged in the audit/access log.
- What the system does: All four roles can upload, replace, or remove their own profile photo (POST/DELETE /api/v1/me/photo, rate-limited to 10 uploads/15 min/user). Uploads are validated by magic bytes (JPEG, PNG, WebP only; max 2 MB), stripped of EXIF metadata, and resized with sharp to max 512x512 WebP (< 300 KB). Replacing or removing a photo deletes the old backing file and sets deleted_at (unlike request attachments, old profile photos are not retained). Avatars are visible via /api/v1/files/:fileId to the owner, System Admin, same-college College Admin (excluding System Admins), and officers whose office holds a task for that student. Campus Police opens a student photo via /api/v1/office/tasks/:taskId/student-photo, which records STUDENT_PHOTO in record_view_log (viewable at /office/access-log); receipt views also log POLICE_RECEIPT or PAYMENT_RECEIPT.
- Evidence: `backend/src/modules/me/routes.js`, `backend/src/services/imageProcessor.js`, `backend/src/modules/files/service.js`, `backend/src/modules/office/service.js`, `frontend/src/features/shared/ProfilePage.jsx`, commit 22e88d0, commit 37f4d2d
- Roles affected: Student, Officer, College Admin, System Admin
- Proposed documentation wording: The system shall allow every authenticated user to upload, replace, and remove a profile photo (JPEG, PNG, or WebP up to 2 MB, verified by file signature, stripped of metadata, and resized to at most 512x512 WebP under 300 KB). Profile photos shall be visible only to the owner, System Administrators, same-college College Administrators, and officers handling a task for that student; Campus Police identity-photo views and receipt views shall be recorded in the append-only access log.
- Needs new/updated items: Update FR-008, FR-113, BR-048, UC-36; add new NFR for image processing limits

### Platform settings screen exposes operational parameters and AI limits rather than PDF template, logo, or upload-rule editors
- Category: B
- Status: Live on production
- Documentation reference: FR-012, UC-29
- What the documentation says: The System Administrator configures default language, calendar, PDF language, PDF template and logo, upload rules, deadlines, and announcements in platform settings.
- What the system does: GET/PATCH /api/v1/admin/settings and /admin/settings expose 12 keys: active academic year, active semester label, withdrawal deadline, task reminder days, task overdue days, email retry limit, Lost ID replacement fee, Lost ID payment account, and 4 AI assistant settings (enabled flag, per-minute limit, per-day limit, conversation retention days). Changes are audited. Default language, PDF language/template/logo, session inactivity timeout (30 min), and upload limits (5 MB, JPG/PNG/PDF) are stored in system_configuration or code assets rather than editable on the settings page.
- Evidence: `backend/src/modules/admin/service.js`, `backend/src/modules/admin/routes.js`, `frontend/src/features/system-admin/AdminSettingsAndImportPages.jsx`, `docs/03_DATABASE_SCHEMA.sql`
- Roles affected: System Admin
- Proposed documentation wording: The system shall allow the System Administrator to configure the active academic year and semester, withdrawal deadline, office reminder and overdue thresholds, email retry limit, default Lost ID replacement fee and payment instructions, and AI Clearance Assistant availability, rate limits, and conversation retention period, with every change audited.
- Needs new/updated items: Update FR-012 and UC-29

### College Administrator office authority is paired with System Admin cross-college office management and same-type officer moves
- Category: B
- Status: Live on production
- Documentation reference: FR-021, FR-027, BR-007, BR-009, UI-04
- What the documentation says: The College Administrator manages officers, accounts, offices, and workload for their college under UI-04; the System Administrator registers colleges and global roles.
- What the system does: Office management is shared across /offices (routing System Admin to AdminOfficesPage and College Admin to CollegeOfficesPage) plus /college/offices, /college/staff, and /admin/offices. College Admins manage unlocked offices of their own college and can assign, remove, or move existing officers of their own college across same-type offices (moving across different office types is rejected server-side because changing role requires System Admin). Removing or moving the last active officer from an office with open PENDING/WAITING tasks is blocked by the strand guard unless a replacement is provided; removing an officer releases their directly assigned open tasks back to the office pool. System Admin can create, edit, lock, deactivate, and reactivate offices for any college as well as university-wide offices.
- Evidence: `backend/src/modules/college/routes.js`, `backend/src/modules/college/service.js`, `backend/src/modules/admin/officeService.js`, `backend/src/services/officeAssignmentRules.js`, `frontend/src/features/college-admin/CollegeOfficesPage.jsx`, `frontend/src/features/college-admin/CollegeStaffPage.jsx`, `frontend/src/features/system-admin/AdminOfficesPage.jsx`, commit c052e35, commit d2cfba2
- Roles affected: College Admin, System Admin
- Proposed documentation wording: The system shall allow College Administrators to manage unlocked offices of their own college and assign, move (within the same office type), or unassign existing officer accounts belonging to their college, while blocking any change that would leave an office with open tasks unstaffed. System Administrators shall hold full office management authority across all colleges and university-wide offices, including locking offices against college-level edits.
- Needs new/updated items: Update FR-021, FR-027, BR-007, BR-009, UI-04; add BR for office-type match and strand protection

### Global monitoring and reports provide real DB-driven analytics, Addis Ababa date ranges, aggregate clearance summary, and CSV export
- Category: B
- Status: Live on production
- Documentation reference: FR-016, FR-115, UC-27
- What the documentation says: The System Administrator views global aggregate reports and monitoring information; administrators view or export counts and turnaround statistics.
- What the system does: All dashboards (/admin, /college, /office) compute live MySQL metrics with Addis Ababa timezone date ranges (Last 7 days, Last 30 days, All time, Custom) and zero synthetic fallback. System Admin also has an aggregate-only Completed Clearances Summary page (/admin/clearance-summary, GET /api/v1/admin/clearance-summary) showing counts by college, form type, and month with removable filter chips and zero individual student data. Exports produce formula-safe CSV files rather than PDF report documents.
- Evidence: `backend/src/modules/admin/service.js`, `backend/src/utils/dateRange.js`, `frontend/src/features/system-admin/AdminDashboardPage.jsx`, `frontend/src/features/system-admin/AdminClearanceSummaryPage.jsx`, commit 85e9291, commit c51927a
- Roles affected: System Admin, College Admin
- Proposed documentation wording: The system shall provide database-driven dashboards and an aggregate-only Completed Clearances Summary for the System Administrator broken down by college, form type, and month using Addis Ababa calendar dates, with CSV export and no individual student identifiers.
- Needs new/updated items: Update FR-016, FR-115, UC-27; add FR for aggregate clearance summary page

### Announcements support scheduling, audience selection, read tracking, and audited in-place editing (English-only, in-portal only)
- Category: B
- Status: Live on production
- Documentation reference: FR-123, UC-30
- What the documentation says: University and college administrators publish announcements shown to students and staff in their chosen language.
- What the system does: System Admin manages UNIVERSITY-scoped announcements and College Admin manages COLLEGE-scoped announcements (strictly 404 on cross-college access) via /api/v1/manage/announcements. Announcements support DRAFT, SCHEDULED (auto-published by announcementJob.js), PUBLISHED, and UNPUBLISHED states, mandatory audience selection (Students and/or Staff), pinning, per-user read tracking (announcement_read, 404 for non-visible items), and in-place editing of published announcements that stamps edited_at, shows an "Edited" label to readers, and writes a before/after ANNOUNCEMENT_UPDATED audit entry. Only English text (language = "en") is stored and no email is sent when publishing.
- Evidence: `backend/src/modules/manage-announcements/routes.js`, `backend/src/modules/announcements/routes.js`, `backend/src/jobs/announcementJob.js`, `frontend/src/features/college-admin/ManagedAnnouncementsPage.jsx`, `frontend/src/features/shared/AnnouncementsPage.jsx`, commit 7429802
- Roles affected: System Admin, College Admin, Officer, Student
- Proposed documentation wording: The system shall allow System Administrators to manage university-wide announcements and College Administrators to manage own-college announcements with draft, scheduled, published, and unpublished states, required audience selection (Students and/or Staff), pinning, read tracking, and audited in-place editing that displays an Edited indicator to readers.
- Needs new/updated items: Update FR-123, UC-30, and SystemAnnouncement class/table description

### Completed records search provides individual completion PDF downloads and CSV list exports rather than bulk PDF archive export
- Category: B
- Status: Live on production
- Documentation reference: FR-026, UC-37
- What the documentation says: College Administrators and Registrar Officers search completed records and export them as PDF within scope.
- What the system does: College Admins (/college/records) and Registrar Officers (/office/records) can search, filter, and open completed records within their scope and download any individual completion PDF via GET /api/v1/requests/:requestId/completion/pdf. College Admin can mark records FILED. Bulk list exports across admin/college tables are CSV rather than multi-record PDF archives.
- Evidence: `backend/src/modules/college/routes.js`, `backend/src/modules/office/routes.js`, `backend/src/modules/requests/routes.js`, `frontend/src/features/college-admin/CollegeRecordsPage.jsx`, `frontend/src/features/office/RegistrarRecordsPage.jsx`
- Roles affected: College Admin, Officer (Registrar)
- Proposed documentation wording: The system shall allow College Administrators and Registrar Officers to search and inspect completed clearance records within their scope, download individual completion PDFs, and mark college records as filed.
- Needs new/updated items: Update FR-026 and UC-37

### Email delivery uses Resend HTTPS API with metadata-only logging, daily/monthly quotas, queued batch retries, and English-only content
- Category: B
- Status: Live on production
- Documentation reference: FR-098, BR-064, BR-066, UC-26
- What the documentation says: Notifications are delivered by email and in-app in the user chosen language, with delivery status recorded and up to 3 configurable retries.
- What the system does: Notifications are created in notification (IN_APP and EMAIL) in English only. Email delivery runs through deliverTrackedEmail and emailAdapter.js using the Resend HTTPS API (EMAIL_MODE=resend required in production; console mode only in dev/test). Delivery records in email_delivery_log store metadata only (no text_body or html_body) and never record SENT without a provider message ID. Transient errors retry inline twice (500ms, 1500ms) with a Resend Idempotency-Key and are later retried by emailRetryJob.js up to notify.email_retry_limit (default 3). Configurable daily (90) and monthly (2,800) caps queue excess mail as QUEUED_LIMIT and drain in batches (EMAIL_BATCH_SIZE=10) when quota resets. Suppressed addresses (FLAGGED_FAKE, BOUNCED, COMPLAINED) are skipped and logged as SKIPPED_SUPPRESSED while in-app notifications still deliver.
- Evidence: `backend/src/services/emailAdapter.js`, `backend/src/services/emailDeliveryService.js`, `backend/src/services/notificationService.js`, `backend/src/jobs/emailRetryJob.js`, commit 2e9537a, commit 15cccc3
- Roles affected: System, All roles
- Proposed documentation wording: The system shall deliver workflow and lifecycle notifications both in-application and by email via an HTTPS email API, recording metadata-only delivery logs with provider message IDs, enforcing configurable daily and monthly sending quotas with idempotent queued retries, and suppressing deliveries to flagged, bounced, or complained addresses without affecting in-application delivery.
- Needs new/updated items: Update FR-098, BR-064, BR-066, UC-26; add EmailDeliveryLog class and table

### Official form numbers track confirmation status and completion PDFs use an English AAU seal + Main Gate watermark template on local storage
- Category: B
- Status: Live on production
- Documentation reference: FR-049, FR-102, BR-061
- What the documentation says: Each form carries its official form number; completion generates a PDF with unique reference, approval marks, official form number, QR code, and campus logo in the configured language.
- What the system does: form_type stores official_form_no together with form_no_status (CONFIRMED or TO_CONFIRM, displaying e.g. "CWR/14/07 (to confirm)" for Evening clearance). pdfService.js renders an A4 single-page PDF via pdfkit featuring the official AAU seal, an AAU Main Gate header watermark, numbered office approval marks (office title, approver full name, date), QR verification card, and SHA-256 hash in English only. Generated PDFs are written to local storage (STORAGE_DIR/pdfs) rather than the S3 bucket driver.
- Evidence: `backend/src/services/pdfService.js`, `backend/src/assets/aau-main-gate-watermark.jpg`, `backend/src/modules/forms/service.js`, `docs/03_DATABASE_SCHEMA.sql`, commit 18ed8bb
- Roles affected: System, Student, Officer (Registrar), College Admin
- Proposed documentation wording: The system shall store each clearance form official number with a confirmation status indicator and generate a single-page A4 completion PDF in English containing the AAU seal, Main Gate watermark, unique reference, numbered office approval marks, QR verification code, and stored SHA-256 integrity hash.
- Needs new/updated items: Update FR-049, FR-102, BR-061

### Institutional data import is split into Academic Dataset CSV Import and a multi-step CSV/XLSX Bulk User Import
- Category: B
- Status: Live on production
- Documentation reference: FR-124, UC-31
- What the documentation says: Administrators import colleges, programs, modalities, and user names, IDs, and emails from institutional data files.
- What the system does: System Admin has two import workflows: (1) /admin/import (/api/v1/admin/imports) for CSV validation and commit of COLLEGES, DEPARTMENTS, PROGRAMS, and STUDENTS datasets, and (2) /admin/users/import (/api/v1/admin/users/import/inspect|validate|commit) accepting CSV and XLSX files (via csv-parse and exceljs) with column mapping, row-level dry-run validation, idempotent re-import, support for Student, Officer (refusing unknown or wrong-college offices without auto-creating offices), College Admin, and System Admin accounts, and optional invite emails subject to deliverability suppression and quotas. College Admins cannot import users.
- Evidence: `backend/src/modules/admin/userImportService.js`, `backend/src/services/importService.js`, `backend/src/modules/admin/routes.js`, `frontend/src/features/system-admin/AdminUserImportPage.jsx`, `frontend/src/features/system-admin/AdminSettingsAndImportPages.jsx`, commit 99ae8ac, commit c052e35
- Roles affected: System Admin
- Proposed documentation wording: The system shall allow only the System Administrator to import institutional academic datasets via CSV and to bulk-import student and staff user accounts via CSV or XLSX with header inspection, column mapping, dry-run validation, strict office-scope verification, idempotent re-import, and quota-aware optional invite emails.
- Needs new/updated items: Update FR-124, UC-31; add ImportBatch and ImportRowError classes

### Role permissions are database-driven and editable with immutable role codes and an enforcement-mode switch
- Category: B
- Status: Live on production
- Documentation reference: FR-011
- What the documentation says: The System Administrator manages global roles, role templates, and permissions of the platform.
- What the system does: The 16 role codes are immutable (roles cannot be created, renamed by code, or deleted in the UI; display titles are edited separately at /admin/titles). System Admin edits permission assignments per role on /admin/roles via PUT /api/v1/admin/roles/:roleId/permissions and POST /api/v1/admin/roles/:roleId/permissions/reset with optimistic concurrency (permissions_version), grouped searchable multi-select drawer, unsaved-changes guard, review diff confirmation, CSV export, and server-side safety/strand guards. Enforcement is controlled by PERMISSIONS_ENFORCEMENT (legacy or database; now active in database mode on production), with an in-memory cache (30s TTL + 5s version-sum cross-instance check + immediate invalidation).
- Evidence: `backend/src/services/permissionCatalog.js`, `backend/src/services/permissionService.js`, `backend/src/middleware/requirePermission.js`, `backend/src/modules/admin/rolePermissionsService.js`, `frontend/src/features/system-admin/AdminRolesPage.jsx`, commit 65a4123, commit e99677a, commit 7d1defa
- Roles affected: System Admin
- Proposed documentation wording: The system shall maintain a fixed catalogue of internal role identifiers and allow the System Administrator to edit and reset database-enforced permission assignments per role using optimistic concurrency, review-before-save diffs, audit logging, and immediate cache invalidation across active sessions without logging users out.
- Needs new/updated items: Update FR-011; add new FR/BR/NFR entries for permission safety guards, strand guards, and acting-role enforcement

### AI Clearance Assistant caps knowledge uploads at 20 MB and intercepts status and prompt-injection queries locally
- Category: B
- Status: Live on production
- Documentation reference: FR-129, FR-132, NFR-013, UC-51
- What the documentation says: Gemini File Search accepts files up to 100 MB (NFR-013.1), and for status questions the assistant explains from official documents where status is shown before pointing to the Student Portal (UC-51).
- What the system does: Knowledge document uploads are capped at 20 MB in validateKnowledgeFile (PDF, DOCX, TXT, Markdown only) to stay within the 0.5 GB RAM host budget. Personal status questions (STATUS_PATTERNS) and workflow-mutation/prompt-injection attempts (INJECTION_PATTERNS) are detected locally by pure regex guards before any Gemini API call or clearance DB query, returning immediate STATUS_REDIRECT (linking to /student/requests) or REFUSED responses. Per-student limits default to 3 requests/minute, 30/day, and 180-day conversation retention (all configurable).
- Evidence: `backend/src/modules/ai/adminService.js`, `backend/src/modules/ai/studentService.js`, `backend/src/services/geminiService.js`, `backend/src/jobs/aiIndexingJob.js`, `backend/src/jobs/chatRetentionJob.js`
- Roles affected: Student, System Admin
- Proposed documentation wording: The system shall cap official knowledge document uploads at 20 MB (PDF, DOCX, TXT, or Markdown) and locally intercept student status inquiries and workflow-override prompts before calling the AI service, directing students to their Student Portal status view without reading or transmitting clearance records.
- Needs new/updated items: Update FR-129, FR-132, NFR-013, and UC-51

### Workflow office resolution adds university-wide office fallback and returns a clear 409 when a clearing office is missing
- Category: B
- Status: Live on production
- Documentation reference: FR-052, FR-062, BR-018
- What the documentation says: An office belongs to one college or has a form-specific university-wide scope; Undergraduate and Lost ID requests route through their configured offices.
- What the system does: When resolving a COLLEGE_OWN_OFFICE stage at submission, routeResolver.js first looks up an active college-scoped office (matching department when required, then college-wide) and falls back to an active university-wide office of that office type if no college-scoped office exists. If no active office exists for any required stage, submission fails cleanly with HTTP 409 identifying the missing office instead of an internal server error.
- Evidence: `backend/src/engine/routeResolver.js`, `backend/src/engine/index.js`, commit c868b73
- Roles affected: Student, System
- Proposed documentation wording: The system shall resolve each workflow stage to the student college office (matching department where applicable), falling back to an active university-wide office of the same type when no college-level office is configured, and shall return an actionable conflict error if any required office on the route is missing.
- Needs new/updated items: Update FR-052, FR-062, and BR-018

### Full four-workflow live system supersedes the single-slice prototype constraint while formal usability and 360px/axe audits remain open
- Category: B
- Status: Live on production
- Documentation reference: BR-026, BR-070, NFR-001, NFR-002, NFR-005, NFR-007
- What the documentation says: Industrial Project I builds only one English undergraduate slice with synthetic data; NFR-001 specifies 30-min sessions and RBAC; NFR-002 specifies 360px mobile, WCAG 2.2 AA with axe/Lighthouse/NVDA/TalkBack and a 5-student usability test; NFR-005 specifies no-code configuration of workflows, titles, settings, and permissions.
- What the system does: All four clearance workflows (Undergraduate, Evening, Graduate, Lost ID) plus AI Assistant, Governance Proposals, Academic Structure, Active Sessions, Profile Photos, and Database-Driven Permissions are built and live on Railway. Demo seeding refuses to execute when NODE_ENV=production; live testing uses designated team @aau.edu.et accounts. Security adds server-side user_session tracking, CSRF header enforcement (X-Requested-With: aau-clearance), Helmet CSP/COOP headers, and per-IP/per-user rate limiters. Responsive checks pass at 390px–1440px in light and dark modes (360px was checked in early Phase 3; formal axe/Lighthouse/NVDA/TalkBack and 5-student timed usability trials have not been formally recorded). Permissions, display titles, and operational settings are configurable without code changes, whereas workflow stage editing is still DB/code-seeded.
- Evidence: `backend/src/app.js`, `backend/src/middleware/csrf.js`, `backend/src/middleware/rateLimit.js`, `backend/src/seed/run.js`, `docs/PROGRESS.md`, commit 926c655, commit ad7a0e8
- Roles affected: All roles
- Proposed documentation wording: The system shall implement all four clearance workflows in a production-hardened web application enforcing Google OAuth domain restrictions, server-side session revocation, CSRF header checks, security headers, rate limiting, production seed refusal, and responsive WCAG AA light and dark interfaces.
- Needs new/updated items: Update BR-026, BR-070, NFR-001, NFR-002, NFR-005, and NFR-007

### In-app notification bell marks displayed items read on open with optimistic updates, 99+ cap, and cross-tab sync
- Category: B
- Status: Live on production
- Documentation reference: FR-077
- What the documentation says: The system shows the student the notifications of the request in the application.
- What the system does: Every role shares a single unread-count state (useUnreadNotifications.js) across the header bell badge and /notifications page. Opening the bell panel immediately marks only the loaded/displayed unread notifications as read via POST /api/v1/notifications/read-batch (idempotent, session-scoped), dropping the badge optimistically with rollback and Retry on error while keeping a temporary "New" highlight on those items until the panel closes. The badge hides at 0, caps at 99+, announces changes politely to screen readers, polls every 60 seconds (paused when hidden, refreshed on focus), discards stale in-flight poll responses via mutation epochs, and syncs across browser tabs.
- Evidence: `backend/src/modules/notifications/routes.js`, `frontend/src/app-shell/NotificationPanel.jsx`, `frontend/src/hooks/useUnreadNotifications.js`, `frontend/src/features/shared/NotificationsPage.jsx`, commit e09cb19
- Roles affected: Student, Officer, College Admin, System Admin
- Proposed documentation wording: The system shall provide a real-time in-application notification panel for all roles that marks displayed unread notifications as read immediately when opened, updates the unread badge optimistically with rollback on failure, caps badge counts at 99+, preserves a visual new-item indicator while the panel remains open, and synchronizes unread counts across tabs.
- Needs new/updated items: Update FR-077; add new UI/FR specification for notification bell behaviour

### Role workspaces extend the common shell with clickable KPI cards, dark mode, hover-expandable sidebar groups, and no-spec-text enforcement
- Category: B
- Status: Live on production
- Documentation reference: UI-01, UI-02, UI-03, UI-05, UI-06
- What the documentation says: The five core role interfaces share a header, collapsible left navigation, and footer using sample data and light styling.
- What the system does: All role workspaces share a token-driven light and dark design system (with WCAG AA contrast and a header theme toggle), live MySQL-driven dashboards with clickable KPI cards that navigate with URL filter parameters and removable filter chips, and collapsible sidebar navigation groups (with hover-to-expand and click-to-pin on mouse devices, per-user localStorage state, auto-open for active routes, current-section marker when closed, closed-group pending badge dot, 68px collapsed desktop icon rail, and >=44px mobile touch targets). An automated unit test (noSpecText.test.js) enforces that zero specification codes (FR/BR/NFR/DC/SA) or "pilot" wording appear in the user interface.
- Evidence: `frontend/src/app-shell/Sidebar.jsx`, `frontend/src/app-shell/navConfig.js`, `frontend/src/app-shell/Header.jsx`, `frontend/src/app-shell/AppShell.jsx`, `frontend/tests/unit/noSpecText.test.js`, commit b15fd5a, commit 498b448, commit 46b4d63, commit 78f00af
- Roles affected: Student, Officer, College Admin, System Admin
- Proposed documentation wording: The system shall present all role workspaces within a responsive light-and-dark application shell featuring collapsible navigation groups (with desktop hover expansion and click pinning), clickable dashboard summary cards linked to filtered views, and plain-language interface text free of internal specification codes.
- Needs new/updated items: Update UI-01, UI-02, UI-03, UI-05, UI-06, and §3.5

## 5. Category C — New (not in the documentation)

#### Area 1. Authentication and sessions

### Server-side active sessions and per-device sign-out management
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Every sign-in creates a row in user_session storing a SHA-256 hash of the session JWT, parsed browser, OS, device type, full client IP address (read behind trusted proxy), optional proxy geo-location hint, sign-in time, last active time, and expiry. On their Profile Security tab, any user can list all active devices (GET /api/v1/me/sessions, showing the full IP address so they can recognize unfamiliar devices), end any single session (DELETE /api/v1/me/sessions/:sessionId), or sign out all other devices (POST /api/v1/me/sessions/revoke-others). Sliding token renewal retains previous_token_hash for a 15-second grace window so simultaneous browser requests (Promise.all) are never rejected as signed out, and valid pre-deploy cookies without a row are backfilled automatically on next request.
- Evidence: `backend/src/services/userSessionService.js`, `backend/src/middleware/session.js`, `backend/src/modules/me/routes.js`, `backend/src/db/migrations.js`, `frontend/src/features/shared/ProfilePage.jsx`, commit ad7a0e8
- Roles affected: Student, Officer, College Admin, System Admin
- Proposed documentation wording: The system shall record each authenticated session server-side with device browser, operating system, device type, client IP address, and activity timestamps, and shall allow every user to view active sessions on their Security page (with full IP address visible to the account owner only) and revoke individual or all other sessions immediately, while preserving a short token-rotation grace window for concurrent requests.
- Needs new/updated items: New FR, new NFR, new UC, new UserSession class & user_session table

### Per-user "My activity" audit view for all roles
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Every authenticated role has a /my-activity page in the sidebar backed by GET /api/v1/me/activity, /activity/summary, and /activity/export. Results are strictly filtered server-side by req.auth.userId (client userId parameters are ignored). It shows plain-language event names (sign-ins with parsed browser summary only, sign-outs, failed attempts on their own account, session expiries, profile updates, and own actions) without exposing IP addresses, raw user agents, internal IDs, or other users personal data. Staff and admins get KPI cards, an activity chart, filter bar, table, and CSV export; students get a lighter timeline view without tables or CSV export.
- Evidence: `backend/src/modules/me/routes.js`, `backend/src/modules/audit/service.js`, `frontend/src/features/shared/MyActivityPage.jsx`, `frontend/src/app-shell/navConfig.js`, commit edcf77c
- Roles affected: Student, Officer, College Admin, System Admin
- Proposed documentation wording: The system shall provide every authenticated user with a self-scoped My Activity page displaying plain-language records of their own sign-ins, sign-outs, session events, profile updates, and workflow actions enforced strictly by the session user identifier, showing a browser summary without IP addresses and omitting tables and CSV export for students.
- Needs new/updated items: New FR, new UC, update UI-01..UI-06

### Privacy-preserving authentication audit hooks, IP masking, and failed-login rate collapsing
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Sign-in, sign-out, failed sign-in, session expiry, and global audit views/exports are recorded through non-blocking safeWriteAudit so an audit failure never blocks or breaks sign-in. Audit rows store parsed "Browser on OS" (never raw User-Agent) and masked IPs (IPv4 last octet zeroed /24; IPv6 truncated to /64). Failed sign-ins by non-users store only the attempted email domain and reason code (never the full email) and collapse repeated identical failures within 60 seconds. Session expiry audits are deduplicated per user over a 5-minute window. GLOBAL_AUDIT_VIEWED is logged once per session on first load and on every global audit CSV export (not on pagination/filtering). Masked IP and device details appear only in System Admin global audit.
- Evidence: `backend/src/services/auditService.js`, `backend/src/modules/audit/service.js`, `backend/src/modules/auth/service.js`, `frontend/src/features/system-admin/AdminAuditPage.jsx`, commit edcf77c
- Roles affected: System, System Admin
- Proposed documentation wording: The system shall record authentication and audit-access events non-blockingly using masked IP addresses (/24 IPv4, /64 IPv6), parsed browser and operating-system summaries, and domain-only identifiers for unknown failed sign-ins, collapsing repeated failed attempts from one source within 60 seconds and showing IP details only to System Administrators.
- Needs new/updated items: New FR, new BR, new NFR under Auditability & Privacy

#### Area 2. Users and roles

### Full-field role change, soft-delete account removal, and audited account restoration
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: System Admin user detail (/admin/users/:userId) supports: (1) Change Role (PUT /api/v1/admin/users/:userId/role) collecting every required field for the target role (student ID/college/department/program/level/modality/sponsorship for Student; college for College Admin; active office for Officer) and revoking conflicting old assignments; (2) Remove Account (POST /api/v1/admin/users/:userId/remove) performing a soft delete (status = REMOVED, removed_at, removed_by, removed_reason), revoking active sessions and role assignments while preserving audit history and blocking email reuse; (3) Restore Account (POST /api/v1/admin/users/:userId/restore) reactivating a soft-removed account with a mandatory reason and audit entry; plus Suspend/Reactivate, Reset Access (unlinking Google subject + revoking sessions), Resend Invite, and bounded Bulk Actions.
- Evidence: `backend/src/modules/admin/usersService.js`, `backend/src/modules/admin/routes.js`, `frontend/src/features/system-admin/AdminUsersPage.jsx`, `frontend/src/features/system-admin/AdminUserDetailPage.jsx`, commit 5a0782b, commit 25091da
- Roles affected: System Admin
- Proposed documentation wording: The system shall allow the System Administrator to change a user role while collecting all target-role attributes atomically, soft-remove an account with a mandatory reason while preserving history and blocking email reuse, restore a soft-removed account with a mandatory reason, and reset Google sign-in binding with full audit logging.
- Needs new/updated items: New FR, new BR, new UC, update User class & user_account columns

### Cascading college, department, scope, and office-type filters in user and office management forms
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Add User, Change Role, Edit Office, and Officer Assignment dialogs provide live database-backed cascading filters: Student creation filters College -> Department -> Program (immediately reflecting newly created programs via /api/v1/admin/users/lookups); Officer creation and assignment filter Scope (College vs University-wide) -> College -> Department -> Office Type -> Active Office, and surface existing officer assignments with explicit transfer/move options when an officer is already assigned elsewhere.
- Evidence: `backend/src/modules/admin/usersService.js`, `backend/src/modules/admin/officeService.js`, `frontend/src/features/system-admin/AdminUsersPage.jsx`, `frontend/src/features/system-admin/AdminOfficesPage.jsx`, commit 0f0641d, commit 8b72f50, commit d8765a5
- Roles affected: System Admin, College Admin
- Proposed documentation wording: The system shall provide dependent, database-backed organizational filters (scope, college, department, program, and office type) in user-creation, role-change, office-editing, and officer-assignment forms, and shall warn and provide explicit transfer handling when assigning an officer who already holds an office assignment.
- Needs new/updated items: New FR, update UI-02 and UI-04

### Academic Structure management module and provenance-tracked AAU reference taxonomy
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Adds a full Academic Structure module: System Admin (/admin/academic-structure) has overview KPIs, searchable list/filter views, interactive hierarchy tree, detail drawer, create/edit/deactivate/reactivate (with reason) for colleges, departments, and programs, bulk status changes, and CSV export. College Admin (/college/academic-structure) has a strictly read-only, own-college version (GET-only, 404 on cross-college IDs). Backed by 12 additive tables (academic_unit, program_offering, ref_source_register, and 9 ref_* classification tables) auto-populated once from verified AAU reference data on fresh databases.
- Evidence: `backend/src/db/referenceSchemaMigrations.js`, `backend/src/seed/aauReferenceData.js`, `backend/src/modules/admin/academicStructureService.js`, `backend/src/modules/college/academicStructureService.js`, `frontend/src/features/system-admin/AdminAcademicStructurePage.jsx`, `frontend/src/features/college-admin/CollegeAcademicStructurePage.jsx`, commit 5ea8fa0, commit 93fb031
- Roles affected: System Admin, College Admin
- Proposed documentation wording: The system shall provide a System Administrator Academic Structure console for managing colleges, schools, departments, programs, and multi-modality offerings with hierarchy browsing and audited status changes, and a strictly read-only own-college Academic Structure view for College Administrators.
- Needs new/updated items: New FR, new UC, new classes (AcademicUnit, Department, ProgramOffering, ReferenceLookups) & 12 tables

### Read-only College People directory for College Administrators
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Provides College Administrators a dedicated read-only directory at /college/people (/api/v1/college/people, /:userId, /export) listing students and officers belonging strictly to their own college (never System Admins or other colleges; cross-college IDs return 404), with search, role/status filters, detail drawer, and audited CSV export.
- Evidence: `backend/src/modules/college/peopleService.js`, `backend/src/modules/college/routes.js`, `frontend/src/features/college-admin/CollegePeoplePage.jsx`, commit 99ae8ac
- Roles affected: College Admin
- Proposed documentation wording: The system shall provide each College Administrator with a read-only directory and audited CSV export of students and office officers within their own college, excluding System Administrators and returning Not Found for users outside the college.
- Needs new/updated items: New FR, new UC, update UI-03

#### Area 3. Roles and Permissions

### Plain-language 38-permission catalogue, enforcement-mode banner, and database-driven permission engine
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Defines 38 canonical permission codes grouped into 7 plain-language categories (Clearance workflow, Records, College management, Platform administration, Announcements, Audit and monitoring, Student) across 5 role families (Platform, College, Office officers, Records and library, Students). Of the 38 codes: 33 are active and enforced across all backend route groups via requirePermission(...), 4 are marked "Not yet available" and read-only (TRANSFER_RECORDS, ACKNOWLEDGE_TRANSFER, SEARCH_ARCHIVE, MANAGE_KENNEDY_STAFF), and 1 is retired (READ_AUDIT_COLLEGE). When PERMISSIONS_ENFORCEMENT=legacy, GET /api/v1/admin/roles returns enforcementMode="legacy" and the Roles & Permissions page shows a plain-language notice that saved edits take effect once permission control is enabled; switching to database mode removes the notice automatically. /api/v1/auth/me exposes effectivePermissions for the caller acting role only.
- Evidence: `backend/src/services/permissionCatalog.js`, `backend/src/services/permissionService.js`, `backend/src/middleware/requirePermission.js`, `backend/src/db/permissionMigrations.js`, `backend/src/modules/admin/rolePermissionsService.js`, `frontend/src/features/system-admin/AdminRolesPage.jsx`, commit 65a4123, commit 5ad30ae, commit ca49131, commit 304a2ad, commit 7d1defa
- Roles affected: System Admin, All roles (enforced server-side)
- Proposed documentation wording: The system shall enforce backend API authorization from database-stored role-permission mappings via a single cached permission service supporting an operational enforcement-mode switch (legacy or database), exposing the acting role effective permissions to the client and displaying a clear status notice whenever legacy mode is active.
- Needs new/updated items: New FR, new NFR, update Role/Permission classes & add role.permissions_version, role.updated_at

#### Area 6. Governance

### College-to-System-Admin governance proposals and student reports workflow
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Because College Administrators cannot directly deactivate user accounts or override locked offices, a dedicated governance_proposal workflow links College Admins (/college/proposals) to a shared System Admin inbox (/admin/proposals, with a live pending count badge in the sidebar). College Admins can submit three own-college proposal types: USER_DEACTIVATION (officers of their college, never self or System Admin), OFFICE_DEACTIVATION (own college offices), and STUDENT_REPORT (reporting student issues/status updates to System Admin), and can withdraw PENDING items. A stored generated column + unique index (uq_gp_pending_target on pending_target_key) guarantees at most one PENDING proposal per target even under simultaneous requests. System Admin approves or declines atomically: approving USER_DEACTIVATION enforces last-System-Admin and office strand guards, releases open officer tasks to the office pool, revokes sessions, and sets status=INACTIVE; approving OFFICE_DEACTIVATION blocks if open tasks remain and locks/deactivates the office; approving STUDENT_REPORT resolves the report without silently mutating student data. Both submission and decision send in-app + email notifications and write audit logs.
- Evidence: `backend/src/modules/proposals/service.js`, `backend/src/modules/proposals/schemas.js`, `backend/src/modules/college/routes.js`, `backend/src/modules/admin/routes.js`, `backend/src/db/migrations.js`, `frontend/src/features/college-admin/CollegeProposalsPage.jsx`, `frontend/src/features/system-admin/AdminProposalsPage.jsx`, commit d2cfba2
- Roles affected: College Admin, System Admin
- Proposed documentation wording: The system shall provide a governance proposal and student-reporting workflow allowing College Administrators to submit and withdraw own-college user deactivation proposals, office deactivation proposals, and student reports (at most one pending proposal per target enforced by database uniqueness), and allowing System Administrators to review, approve (with strand guards and atomic execution), or decline them from a central inbox with notifications and audit trails.
- Needs new/updated items: New FR, new BR, new UC, new GovernanceProposal class & governance_proposal table

#### Area 11. Storage

### System Admin storage usage monitoring, 80% quota warning, and orphaned S3 object cleanup
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Adds GET /api/v1/admin/storage/summary and POST /api/v1/admin/storage/cleanup-orphans (guarded by MANAGE_PLATFORM_SETTINGS). Reports active storage driver (local, s3, or database), configurable STORAGE_QUOTA_MB (default 4096 MB), total active file count and bytes broken down by purpose and driver, near-quota flag at >= 80%, and (when STORAGE_DRIVER=s3) lists unreferenced bucket objects and allows safe audited cleanup of orphans older than 1 hour. (Note: fileStorage.js line 322 references completion_record instead of completion_document — see Open Question 5.)
- Evidence: `backend/src/services/fileStorage.js`, `backend/src/modules/admin/routes.js`, `frontend/src/features/system-admin/AdminSettingsAndImportPages.jsx`, commit 22e88d0
- Roles affected: System Admin
- Proposed documentation wording: The system shall report active file storage usage against a configurable quota with an 80% warning threshold and provide an audited administrative action to remove orphaned object-storage files older than one hour.
- Needs new/updated items: New FR, new NFR

#### Area 10. Email

### Signed Resend bounce and complaint webhook with DB deduplication and admin email-log management
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Exposes POST /api/v1/webhooks/resend mounted before express.json() and CSRF middleware to verify Svix HMAC-SHA256 signatures on the exact raw body (rejecting missing/invalid signatures or timestamps > 5 minutes old; requiring trimmed RESEND_WEBHOOK_SECRET). Deduplicates deliveries via UNIQUE(svix_id) in resend_webhook_event (releasing the claim on processing error so retries are not dropped), marks matching user_account rows BOUNCED or COMPLAINED, writes EMAIL_BOUNCE_RECORDED / EMAIL_COMPLAINT_RECORDED audit entries, and logs unmatched external recipients concisely without PII while returning HTTP 200. System Admin can view per-user delivery logs (GET /admin/users/:userId/email-logs), update deliverability flags (POST /admin/users/:userId/email-deliverability), and trigger a tracked resend (POST /admin/email-logs/:emailLogId/resend).
- Evidence: `backend/src/modules/webhooks/routes.js`, `backend/src/services/emailDeliveryService.js`, `backend/src/modules/admin/usersService.js`, `backend/src/db/migrations.js`, `frontend/src/features/system-admin/AdminUserDetailPage.jsx`, commit 2e9537a, commit a9c0dac, commit d2636d2
- Roles affected: System, System Admin
- Proposed documentation wording: The system shall verify signed email-provider bounce and complaint webhooks against the raw request body, deduplicate events by provider event identifier, automatically suppress future emails to bounced or complained accounts, and allow System Administrators to inspect metadata-only delivery logs, manage deliverability status, and trigger tracked resends.
- Needs new/updated items: New FR, new BR, new NFR, new ResendWebhookEvent class & resend_webhook_event table

### Account lifecycle emails: role-based first-sign-in welcome, optional invite, and account reactivation
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: In addition to clearance workflow notifications, the system sends three account-lifecycle emails via deliverTrackedEmail: (1) FIRST_SIGN_IN_WELCOME tailored by role on a user initial sign-in (tracked by user_account.welcome_email_sent_at with migration backfill so existing accounts never receive retroactive mail), (2) USER_INVITE when creating a user or clicking Resend Invite (off by default on Add User to protect domain reputation; rate-limited to 10/min), and (3) ACCOUNT_REACTIVATED when a suspended/inactive account is reactivated.
- Evidence: `backend/src/services/welcomeEmailService.js`, `backend/src/services/welcomeEmailTemplates.js`, `backend/src/modules/admin/usersService.js`, `backend/src/db/migrations.js`, commit 09e20d4, commit edcf77c
- Roles affected: System, System Admin, All roles (recipients)
- Proposed documentation wording: The system shall send tracked lifecycle emails on optional account invitation, first successful sign-in (once per account, tailored to role), and account reactivation, subject to recipient domain validation, deliverability suppression, and sending quotas.
- Needs new/updated items: New FR, update user_account columns (welcome_email_sent_at)

#### Area 12. Interface

### Public Help & Guide, Accessibility, and Privacy pages and redesigned landing/sign-in experience
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: Provides public, no-sign-in informational pages at /help, /accessibility, and /privacy linked from the application footer and sidebar, plus a redesigned public landing and Google Identity Services sign-in page (/signin) with AAU campus hero imagery and responsive mobile layout, and a centered card layout for /verify.
- Evidence: `frontend/src/features/shared/StaticPages.jsx`, `frontend/src/auth/SignInPage.jsx`, `frontend/src/features/public/VerifyPage.jsx`, `frontend/src/routes.jsx`, commit a10e459, commit 61b84db, commit 108917f
- Roles affected: Public user, All roles
- Proposed documentation wording: The system shall provide public Help & Guide, Accessibility, and Privacy pages accessible without sign-in alongside the university Google Sign-In landing page and public QR verification page.
- Needs new/updated items: Update §3.5 and Table 3.1 notes

#### Area 13. Security and operations

### Startup environment fail-fast checks, advisory-locked 5-job background scheduler, and database health endpoint
- Category: C
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: loadEnv() validates all environment variables via Zod and terminates startup in production if DEV_LOGIN_ENABLED=true, SESSION_JWT_SECRET uses a dev/placeholder value, EMAIL_MODE!=resend, RESEND_API_KEY is missing/placeholder, or STORAGE_DRIVER=s3 is missing bucket credentials. startScheduler() runs 5 background jobs every SCHEDULER_INTERVAL_SECONDS (default 60s) protected by both an in-process flag and a MySQL advisory lock (GET_LOCK("aau_clearance_scheduler_sweep", 0)): reminderJob, emailRetryJob, announcementJob, aiIndexingJob, and chatRetentionJob. GET /api/v1/health reports { status, database, time } for Railway health checks. Idempotent migrations run on boot and auto-seed verified AAU reference data (migration 002) and core form workflow catalog on fresh databases.
- Evidence: `backend/src/config/env.js`, `backend/src/server.js`, `backend/src/jobs/scheduler.js`, `backend/src/modules/health/routes.js`, `backend/src/modules/health/controller.js`, `backend/src/db/migrations.js`, `backend/src/db/coreFormCatalogMigration.js`, commit 3f4927e
- Roles affected: System
- Proposed documentation wording: The system shall validate required production security, email, and storage configuration at startup (failing fast on misconfiguration), expose a database-backed health endpoint, and execute periodic reminder, email-retry, announcement-publishing, AI-indexing, and retention jobs under a database advisory lock.
- Needs new/updated items: New NFRs under Security, Availability, and Operations

#### Reference: Complete 38-Permission Catalogue and Default Role Assignments

| Permission code | Plain-language name | Category | Status | Default roles |
| --- | --- | --- | --- | --- |
| `PUBLISH_ANNOUNCEMENT_COLLEGE` | Publish college announcements | ANNOUNCEMENTS | Active (editable) | College Admin |
| `PUBLISH_ANNOUNCEMENT_UNIVERSITY` | Publish university-wide announcements | ANNOUNCEMENTS | Active (editable) | System Admin |
| `READ_AUDIT_COLLEGE` | Read college audit log | AUDIT_MONITORING | Retired (blocked) | None (retired) |
| `READ_AUDIT_GLOBAL` | Read global audit log | AUDIT_MONITORING | Active (editable) | System Admin |
| `VIEW_CHATBOT_USAGE` | View assistant usage summary | AUDIT_MONITORING | Active (editable) | System Admin |
| `MONITOR_AGGREGATES` | View university-wide summary statistics | AUDIT_MONITORING | Active (editable) | System Admin |
| `APPROVE_RETURN_TASK` | Approve or return tasks | CLEARANCE_WORKFLOW | Active (editable) | All 11 Office Officer roles |
| `VERIFY_PAYMENT_2` | Verify ID replacement payment | CLEARANCE_WORKFLOW | Active (editable) | Registrar Officer |
| `VERIFY_PAYMENT_1` | Verify police receipt payment | CLEARANCE_WORKFLOW | Active (editable) | Campus Police Officer |
| `VIEW_TASK_QUEUE` | View office task queue | CLEARANCE_WORKFLOW | Active (editable) | All 11 Office Officer roles |
| `VIEW_STUDENT_PHOTO` | View student identity photo | CLEARANCE_WORKFLOW | Active (editable) | Campus Police Officer |
| `MANAGE_OFFICES_OFFICERS` | Manage college offices and assignments | COLLEGE_MANAGEMENT | Active (editable) | College Admin |
| `MANAGE_COLLEGE_SETTINGS` | Manage college settings and labels | COLLEGE_MANAGEMENT | Active (editable) | College Admin |
| `MONITOR_COLLEGE_REQUESTS` | Monitor college clearance requests | COLLEGE_MANAGEMENT | Active (editable) | College Admin |
| `REASSIGN_TASK` | Reassign office tasks | COLLEGE_MANAGEMENT | Active (editable) | College Admin |
| `SEND_REMINDER` | Send office reminders | COLLEGE_MANAGEMENT | Active (editable) | College Admin |
| `SUBMIT_PROPOSALS` | Submit proposals and student reports | COLLEGE_MANAGEMENT | Active (editable) | College Admin |
| `IMPORT_DATA` | Import university data and users | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_ACADEMIC_STRUCTURE` | Manage academic structure | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_KNOWLEDGE_BASE` | Manage assistant knowledge base | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_WORKFLOWS` | Manage clearance workflows | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_COLLEGES` | Manage colleges and clearing offices | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_DISPLAY_TITLES` | Manage global display titles | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_KENNEDY_STAFF` | Manage Kennedy Library staff and queue | PLATFORM_ADMIN | Not yet available (read-only) | Kennedy Library Admin |
| `MANAGE_KNOWLEDGE_DOCUMENTS` | Manage official knowledge documents | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_PLATFORM_SETTINGS` | Manage platform settings | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_ROLES_PERMISSIONS` | Manage roles and permissions | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_ROLE_ASSIGNMENTS` | Manage users and role assignments | PLATFORM_ADMIN | Active (editable) | System Admin |
| `MANAGE_PROPOSALS` | Review college proposals and reports | PLATFORM_ADMIN | Active (editable) | System Admin |
| `ACKNOWLEDGE_TRANSFER` | Acknowledge incoming record transfers | RECORDS | Not yet available (read-only) | Central Records (6 Kilo) |
| `MARK_RECORD_FILED` | Mark completed records as filed | RECORDS | Active (editable) | College Admin |
| `SEARCH_ARCHIVE` | Search central clearance archive | RECORDS | Not yet available (read-only) | Central Records (6 Kilo) |
| `TRANSFER_RECORDS` | Transfer records to central records | RECORDS | Not yet available (read-only) | College Admin |
| `VIEW_COMPLETED_RECORDS` | View completed clearance records | RECORDS | Active (editable) | Registrar Officer, College Admin |
| `SUBMIT_REQUEST` | Create and submit clearance requests | STUDENT | Active (editable) | Student |
| `USE_AI_ASSISTANT` | Use Clearance Assistant | STUDENT | Active (editable) | Student |
| `USE_CHATBOT` | Use student guidance chat | STUDENT | Active (editable) | Student |
| `VIEW_OWN_REQUESTS` | View own clearance requests | STUDENT | Active (editable) | Student |

## 6. Category D — Documented but not implemented

### Central undergraduate record handover and 6 Kilo central archive (UI-08)
- Category: D
- Status: Planned (Deferred — schema tables & read-only permissions exist; 0 endpoints, 0 UI)
- Documentation reference: FR-084, FR-085, FR-086, FR-087, FR-088, FR-089, FR-090, FR-091, FR-092, BR-013, BR-054, BR-055, BR-056, BR-057, BR-058, BR-059, BR-071, UC-22, UC-23, UC-33, UC-49, UI-08
- What the documentation says: Originating College Administrators review graduated undergraduate records after graduation (two-week operational window) and transfer them directly to the 6 Kilo College Administrator (central archive), who acknowledges or returns incomplete transfers with reason/complaint notes and searches the central archive under UI-08.
- What the system does: The database schema contains college_record, record_transfer (including complaint_note), record_transfer_item, central_archive, and role ROLE_CENTRAL_RECORDS, and the permission catalogue defines TRANSFER_RECORDS, ACKNOWLEDGE_TRANSFER, and SEARCH_ARCHIVE. However, zero API endpoints and zero frontend pages exist for record transfer, acknowledgement, return, or central archive search; all three permissions are marked "Not yet available" and read-only in the Roles & Permissions editor.
- Evidence: `docs/03_DATABASE_SCHEMA.sql`, `backend/src/services/permissionCatalog.js`, `backend/src/modules/college/routes.js`, `frontend/src/routes.jsx`, `docs/10_POST_PILOT_SPEC.md`
- Roles affected: College Admin, 6 Kilo College Admin (Central Records)
- Proposed documentation wording: Mark FR-084 through FR-092, BR-013, BR-054 through BR-059, BR-071, UC-22, UC-23, UC-33, UC-49, and UI-08 as Phase 2 / Planned (schema prepared; workflow API and UI deferred) until the handover module is implemented.
- Needs new/updated items: Mark deferred in §1.10.3, §2.3.1 (J), §3.2.1, §3.2.2, and §3.2.5

### Temporary approval delegation / substitute approver (FR-035, BR-019, UC-34)
- Category: D
- Status: Planned (Deferred — delegation table exists; 0 endpoints, 0 UI)
- Documentation reference: FR-035, BR-019, UC-34
- What the documentation says: An office head or College Administrator can name a substitute officer for a stated date range, and approval history records both the substitute and the office role.
- What the system does: The delegation table and approval_decision.delegation_id column exist in docs/03_DATABASE_SCHEMA.sql, but there are no API endpoints, service methods, or UI screens to create, edit, or apply delegations. Operational absence is currently handled by College Admin manual task reassignment (POST /api/v1/college/tasks/:taskId/reassign) or assigning another officer to the office.
- Evidence: `docs/03_DATABASE_SCHEMA.sql`, `backend/src/modules/college/routes.js`, `backend/src/modules/office/service.js`, `frontend/src/routes.jsx`
- Roles affected: College Admin, Officer
- Proposed documentation wording: Mark FR-035, BR-019, and UC-34 as deferred (schema reserved; task reassignment and multi-officer office assignments cover operational continuity in the current release).
- Needs new/updated items: Mark deferred in §2.3.1 (D), §3.2.2 (C), and §3.2.5 (UC-34)

### Dedicated Kennedy Library Administrator workspace and staff-management module (UI-07, FR-048)
- Category: D
- Status: Partial (Kennedy Library officer routing works; dedicated admin role/UI deferred)
- Documentation reference: FR-048, UI-07
- What the documentation says: Kennedy Library has a dedicated interface (UI-07) where a Kennedy Library Administrator manages Kennedy staff and queue while Kennedy officers process local 6 Kilo and cross-college Graduate/Lost ID tasks.
- What the system does: Kennedy Library officers (ROLE_LIBRARY_OFFICER assigned to Kennedy Library with cross_college_scope rows) operate in the standard Office Workspace (/office/*) where tasks are tagged as local or cross-college. However, there is no separate UI-07 interface and no endpoints for ROLE_KENNEDY_LIBRARY_ADMIN; MANAGE_KENNEDY_STAFF is marked "Not yet available" and read-only in permissionCatalog.js. Kennedy office staffing is currently managed by System Admin (or 6 Kilo College Admin for college-scoped offices).
- Evidence: `backend/src/services/permissionCatalog.js`, `backend/src/modules/office/service.js`, `frontend/src/routes.jsx`, `frontend/src/features/office/OfficeQueuePage.jsx`
- Roles affected: Officer (Kennedy Library), System Admin
- Proposed documentation wording: The system shall route local 6 Kilo Library tasks and designated cross-college Graduate and Lost ID Library tasks to Kennedy Library officers within the shared Office Workspace with explicit scope labels; dedicated Kennedy Library Administrator staff management (UI-07) is deferred to a future release.
- Needs new/updated items: Update FR-048 and mark UI-07 merged/deferred in Table 3.1

### Interactive no-code workflow version editor and cross-college scope editor
- Category: D
- Status: Partial (DB-driven engine and read-only inspection/validation exist; create/edit/publish API & UI deferred)
- Documentation reference: FR-013, FR-014, FR-121, BR-014, UC-28, UC-45
- What the documentation says: The System Administrator (and College Administrator within limits in UC-28) creates, edits, customizes, and publishes versioned workflow routes and cross-college scopes through the UI without code changes.
- What the system does: Workflow definitions, stages, transitions, and cross-college scopes are data-driven in MySQL (workflow_definition, workflow_stage, workflow_transition, cross_college_scope) and resolved dynamically by routeResolver.js. However, /api/v1/admin/workflows exposes only GET /workflows, GET /workflows/:typeCode, POST /workflows/versions/:workflowId/check (draft validation), and GET /cross-college-scopes. There are no API endpoints or UI editors to create, reorder, modify, publish, or retire workflow versions or cross-college scopes; College Administrators have no workflow configuration routes.
- Evidence: `backend/src/modules/admin/routes.js`, `backend/src/modules/admin/service.js`, `backend/src/db/coreFormCatalogMigration.js`, `frontend/src/features/system-admin/AdminManagementPages.jsx`
- Roles affected: System Admin, College Admin
- Proposed documentation wording: The system shall store versioned clearance workflows and cross-college office scopes as database records inspected and validated through the System Administrator console; interactive workflow-stage editing and cross-college scope editing through the web interface are planned for a later release.
- Needs new/updated items: Mark editing/publishing partial in FR-013, FR-014, FR-121, BR-014, UC-28, UC-45

### Amharic and Afaan Oromoo translations for UI, notifications, announcements, and PDFs
- Category: D
- Status: Partial (i18n framework & Ethiopic font wired; AM & OM resource files empty and disabled)
- Documentation reference: FR-125, NFR-010
- What the documentation says: The complete system provides navigation, forms, status displays, notifications, and announcements in English, Amharic, and Afaan Oromoo with a live switcher that preserves entered data.
- What the system does: i18next, @fontsource/noto-sans-ethiopic, and a header LanguageSwitch dropdown are installed. However, frontend/src/i18n/am.json and om.json are empty objects ({}), and LanguageSwitch.jsx renders Amharic and Afaan Oromoo as disabled "Coming soon" options (only English with 90 keys is active). Announcements, notifications, emails, and completion PDFs are English-only.
- Evidence: `frontend/src/i18n/index.js`, `frontend/src/i18n/en.json`, `frontend/src/i18n/am.json`, `frontend/src/i18n/om.json`, `frontend/src/app-shell/LanguageSwitch.jsx`, `backend/src/modules/manage-announcements/routes.js`, `backend/src/services/pdfService.js`
- Roles affected: All roles
- Proposed documentation wording: The system shall provide an English interface with internationalization infrastructure and Ethiopic font support pre-installed; Amharic and Afaan Oromoo translation packs and localized notifications/PDFs are deferred to the multilingual release.
- Needs new/updated items: Update FR-125 and NFR-010 status to English-active / AM & OM deferred

### System Admin integration management screen (FR-015)
- Category: D
- Status: Deferred (configured via environment variables, no admin UI)
- Documentation reference: FR-015
- What the documentation says: The System Administrator manages configured integrations (Google sign-in and email service) inside the platform.
- What the system does: Google OAuth (GOOGLE_CLIENT_ID), Resend HTTPS API (RESEND_API_KEY, RESEND_WEBHOOK_SECRET, EMAIL_FROM), S3 storage (S3_*), and Gemini File Search (GEMINI_API_KEY, GEMINI_MODEL, GEMINI_FILE_SEARCH_STORE) are configured exclusively through Railway/server environment variables. No /admin/integrations UI or API exists (consistent with the security rule never to expose secrets in the database or UI). External connections to ISIMS, Woreda Police, and payment gateways remain unestablished as required.
- Evidence: `backend/src/config/env.js`, `backend/src/modules/admin/routes.js`, `frontend/src/routes.jsx`
- Roles affected: System Admin
- Proposed documentation wording: The system shall manage external service integrations (Google OAuth, Resend email API, private object storage, and Gemini File Search) through server-side environment configuration with startup validation, without exposing credentials in the web interface, and shall maintain no unapproved links to ISIMS, police, or payment gateways.
- Needs new/updated items: Update FR-015 to reflect environment-managed integrations

### Automated daily database and archive backup job with 4-hour restore verification (NFR-011)
- Category: D
- Status: Partial (manual mysqldump procedures documented; no in-app daily backup job)
- Documentation reference: NFR-011
- What the documentation says: The database and archive are backed up automatically once a day, retained for 30 days, and restorable within 4 hours, with a restore test verified into a clean database.
- What the system does: Accidental deletion protection (NFR-011.2: append-only audit/history triggers, soft-remove accounts, file versioning for request documents) is implemented. However, no automated daily database or file-archive backup job runs inside the application scheduler; backups rely on manual mysqldump execution before deployments and Railway infrastructure controls, and a formal 4-hour clean-database restore drill has not been logged.
- Evidence: `backend/src/jobs/scheduler.js`, `docs/RAILWAY_PRODUCTION_PREP.md`, `docs/PROGRESS.md`
- Roles affected: System Admin / Operations
- Proposed documentation wording: The system shall prevent destructive deletion of clearance records and audit history through database triggers and soft-removal rules, and shall pair application controls with scheduled database and storage backups managed at the hosting infrastructure layer.
- Needs new/updated items: Update NFR-011 to separate application data protection from hosting-layer backup automation

### Automated student reminders ahead of withdrawal and two-week return deadlines (FR-122, BR-027)
- Category: D
- Status: Partial (deadlines displayed to students; automated reminders run for offices only)
- Documentation reference: FR-122, BR-027
- What the documentation says: The system displays both the academic-calendar withdrawal deadline and the two-week return limit printed on forms and sends reminders to the student before them.
- What the system does: deadlines.js computes return_limit_date (+14 days from base date on UG/EV/GR forms) and the Student Dashboard and Request Detail views display both the withdrawal deadline and return limit date. However, reminderJob.js only sends automated SLA reminders to clearing offices (reminder_due_at) and overdue escalations to College Administrators (overdue_due_at); no background job sends pre-deadline reminders to students.
- Evidence: `backend/src/engine/deadlines.js`, `backend/src/jobs/reminderJob.js`, `frontend/src/features/student/StudentDashboardPage.jsx`, `frontend/src/features/student/RequestDetailPage.jsx`
- Roles affected: Student, System
- Proposed documentation wording: The system shall compute and display the academic-calendar withdrawal deadline and the 14-day form return limit on student views; automated pre-deadline reminder notifications to students are planned for a future release.
- Needs new/updated items: Mark student reminder job deferred in FR-122 and BR-027

### College and office aggregate summary reports in PDF format (FR-114)
- Category: D
- Status: Partial (live scoped dashboards and CSV exports exist; PDF report generation for summary stats not built)
- Documentation reference: FR-114
- What the documentation says: Office and College Administrators receive scoped reports of pending requests, turnaround time, and returned requests with PDF or CSV export.
- What the system does: College Administrators (/college) and Officers (/office) have live MySQL-backed dashboards with pending counts, turnaround metrics, return rates, date/form filters, and CSV exports. No PDF export exists for aggregate operational reports (PDF generation is used only for individual clearance completion records).
- Evidence: `backend/src/modules/college/service.js`, `backend/src/modules/office/service.js`, `frontend/src/features/college-admin/CollegeDashboardPage.jsx`, `frontend/src/features/office/OfficeDashboardPage.jsx`
- Roles affected: College Admin, Officer
- Proposed documentation wording: The system shall provide scoped operational dashboards displaying pending counts, turnaround times, and return metrics for College Administrators and Officers with CSV export.
- Needs new/updated items: Update FR-114 to specify CSV export (or mark PDF aggregate export deferred)

### Formal 50-user load testing (NFR-003) and continuous uptime SLA verification (NFR-004)
- Category: D
- Status: Partial (unverified under load — k6/JMeter load test and uptime monitor log not yet run)
- Documentation reference: NFR-003, NFR-004
- What the documentation says: With 50 concurrent users, 95% of requests complete within 3 seconds (verified by k6/JMeter); pilot uptime >= 95% of working hours and >= 95% of emails sent within 5 minutes (verified by uptime monitor and delivery logs).
- What the system does: Database indexes, connection pooling, permission caching, and Resend HTTPS delivery with email_delivery_log timestamps are implemented to support performance and reliability, and zero submitted-request loss is backed by InnoDB transactions. However, neither a 50-user k6/JMeter load benchmark nor a continuous uptime-monitor report has been executed against production.
- Evidence: `docs/PROGRESS.md`, `backend/src/db/pool.js`, `backend/src/db/migrations.js`, `backend/src/services/emailDeliveryService.js`
- Roles affected: System / Operations
- Proposed documentation wording: Retain NFR-003 and NFR-004 as operational verification targets and record their current status as pending formal load and uptime measurement prior to full university launch.
- Needs new/updated items: Add verification status note to NFR-003 and NFR-004

## 7. Category E — Technology and deployment differences

### Single-origin Railway deployment replaces separate Vercel frontend hosting (§1.9.4)
- Category: E
- Status: Live on production
- Documentation reference: none
- What the documentation says: Section 1.9.4 states that the pilot React frontend is built into static files and hosted on Vercel, while the Node.js/Express API and MySQL database run on Railway, and the domain is registered with name.com.
- What the system does: There is no Vercel deployment. One Railway project runs both the web-cms Node.js/Express service and Railway MySQL 8. In production (SERVE_FRONTEND=auto), Express serves the Vite-built React SPA from frontend/dist on the exact same origin (https://web-cms.app) with immutable 1-year caching on /assets and no-cache on index.html, behind Railway single HTTPS reverse proxy (app.set("trust proxy", 1)). This eliminates cross-origin cookie issues for HttpOnly SameSite session cookies.
- Evidence: `backend/src/app.js`, `backend/src/config/env.js`, `docs/RAILWAY_PRODUCTION_PREP.md`, commit 99ae8ac
- Roles affected: All roles / Operations
- Proposed documentation wording: The pilot system shall deploy as a single-origin web service on Railway where the Node.js/Express server serves both the REST API and the built React single-page application over HTTPS at https://web-cms.app alongside a managed Railway MySQL 8 database, with the university Linux server remaining the long-term institutional target.
- Needs new/updated items: Update §1.9.4 and Figure 3.17 deployment notes

### Resend HTTPS API SDK and verified sending domain web-cms.app (§1.9.4)
- Category: E
- Status: Live on production
- Documentation reference: none
- What the documentation says: Section 1.9.4 notes that free cloud hosts may block SMTP ports and therefore the pilot uses an unspecified email service with an HTTPS API.
- What the system does: After confirming Railway blocks outbound SMTP (ETIMEDOUT), the system uses the official resend npm package over HTTPS with verified sender domain web-cms.app (default EMAIL_FROM: AAU Clearance System <clearance@web-cms.app>), requiring EMAIL_MODE=resend and RESEND_API_KEY at production boot, plus a signed Svix webhook at /api/v1/webhooks/resend for bounce and complaint events.
- Evidence: `backend/package.json`, `backend/src/services/emailAdapter.js`, `backend/src/config/env.js`, `backend/src/modules/webhooks/routes.js`, commit 2e9537a
- Roles affected: System / Operations
- Proposed documentation wording: The system shall send transactional emails over HTTPS through the Resend API using the verified domain web-cms.app, enforcing Resend configuration at production startup and processing signed bounce and complaint webhooks.
- Needs new/updated items: Update §1.9.2 and §1.9.4

### Three-driver file storage architecture (mounted Railway Volume, private S3 bucket, and MySQL blob fallback) with local PDF storage
- Category: E
- Status: Live on production (active driver: local Railway Volume; s3 driver built and tested)
- Documentation reference: none
- What the documentation says: Sections 1.9.2 and 1.9.4 refer broadly to "durable storage" and cloud host providers without defining storage drivers or limits.
- What the system does: fileStorage.js supports three STORAGE_DRIVER modes (local default on mounted Railway Volume /app/storage, s3 via @aws-sdk/client-s3 for Railway Storage Buckets / Cloudflare R2, and database via stored_file_blob) and stores storage_driver on every uploaded_file row so pre-existing local volume files remain readable after switching to S3. STORAGE_QUOTA_MB defaults to 4096 MB. Production currently runs STORAGE_DRIVER=local on a mounted Railway Volume. Completion PDFs in pdfService.js currently still write directly to STORAGE_DIR/pdfs (not via S3).
- Evidence: `backend/src/services/fileStorage.js`, `backend/src/services/pdfService.js`, `backend/src/config/env.js`, `backend/package.json`, commit 22e88d0
- Roles affected: System / Operations
- Proposed documentation wording: The system shall abstract file uploads behind a pluggable storage adapter supporting mounted local volumes, private S3-compatible object storage, and database blob storage, recording the storage driver per file so migrations between storage backends preserve access to existing files.
- Needs new/updated items: Update §1.9.2, §1.9.4, and UploadedFile entity attributes (also see Open Question 4)

### Concrete frontend and backend library stack and Railway 0.5 GB RAM / free-tier tuning (§1.9.1, §1.9.2)
- Category: E
- Status: Live on production
- Documentation reference: none
- What the documentation says: Sections 1.9.1 and 1.9.2 list React, JavaScript, HTML5, Tailwind CSS, Node.js, Express, MySQL, and @google/genai (gemini-3.5-flash-lite).
- What the system does: Frontend adds Vite, React Router v6, TanStack React Query, i18next / react-i18next, Recharts, Lucide React icons, and self-hosted @fontsource/inter and @fontsource/noto-sans-ethiopic. Backend adds mysql2, google-auth-library, jsonwebtoken, zod, helmet, cors, cookie-parser, multer, sharp (with sharp.cache(false) and sharp.concurrency(1) tuned for Railway 0.5 GB RAM), pdfkit, qrcode, resend, @aws-sdk/client-s3, csv-parse, exceljs, and dotenv. Testing uses Vitest, React Testing Library, and ESLint. Env loader automatically maps Railway native MYSQL* variables to DB_* when DB_* are unset.
- Evidence: `frontend/package.json`, `backend/package.json`, `backend/src/services/imageProcessor.js`, `backend/src/config/env.js`
- Roles affected: Operations / Engineering
- Proposed documentation wording: The implementation shall use React with Vite, Tailwind CSS, React Router, TanStack Query, Recharts, and i18next on the frontend, and Node.js with Express, mysql2, google-auth-library, jsonwebtoken, Zod, Helmet, Multer, Sharp (memory-bounded), PDFKit, QRCode, Resend, AWS S3 SDK, ExcelJS, csv-parse, and @google/genai on the backend.
- Needs new/updated items: Update §1.9.1, §1.9.2, and Table 1.9

### Startup migrations execute asynchronously on boot without blocking listen or holding a migration advisory lock
- Category: E
- Status: Live on production
- Documentation reference: none
- What the documentation says: Section 1.9.4 does not specify how schema migrations execute during startup.
- What the system does: backend/src/server.js invokes runIdempotentMigrations() asynchronously at boot without awaiting it before app.listen() and without a MySQL advisory lock (logging a warning if deferred), whereas the periodic background scheduler (scheduler.js) uses MySQL GET_LOCK("aau_clearance_scheduler_sweep", 0). Demo seed data (seed/run.js) is strictly opt-in and throws an error in production, while verified AAU reference data (migration 002), permission defaults (migration 003), and the core 4-form workflow catalog are applied idempotently.
- Evidence: `backend/src/server.js`, `backend/src/db/migrations.js`, `backend/src/db/permissionMigrations.js`, `backend/src/db/coreFormCatalogMigration.js`, `backend/src/jobs/scheduler.js`, `backend/src/seed/run.js`
- Roles affected: Operations / System
- Proposed documentation wording: The system shall apply additive, idempotent database migrations automatically at startup without overwriting administrator edits, guard scheduled background jobs with a database advisory lock, and forbid demo seed execution in production environments.
- Needs new/updated items: Add operational startup/migration note to §1.9.4 (also see Open Question 3)

## 8. Category F — Deliberate restrictions added

### Global audit log restricted exclusively to System Administrators; college audit route permanently closed
- Category: F
- Status: Live on production
- Documentation reference: UC-32
- What the documentation says: UC-32 lists both System Administrator and College Administrator as primary actors for viewing the audit log within scope.
- What the system does: Only System Administrators with READ_AUDIT_GLOBAL can view or export the global audit log (/admin/audit, /api/v1/admin/audit*). GET /api/v1/college/audit permanently returns HTTP 403 for all roles, the /college/audit frontend route redirects to /access-denied, READ_AUDIT_COLLEGE is retired and cannot be assigned to any role, and every non-System-Admin user views only their own activity via /my-activity.
- Evidence: `backend/src/modules/college/routes.js`, `backend/src/services/permissionCatalog.js`, `backend/src/db/permissionMigrations.js`, `frontend/src/routes.jsx`, commit 498b448
- Roles affected: College Admin, System Admin
- Proposed documentation wording: The system shall restrict access to the global append-only audit log exclusively to System Administrators; College Administrators, Officers, and Students shall have access only to their own personal activity history.
- Needs new/updated items: Update UC-32, Figure 3.7, and add BR restricting global audit to System Admin

### College Administrators cannot create, import, edit, suspend, or directly deactivate user accounts
- Category: F
- Status: Live on production
- Documentation reference: FR-003, FR-020, UC-02
- What the documentation says: FR-020 and UC-02 allow College Administrators to create officer accounts and manage college-scope user accounts directly.
- What the system does: Only System Administrators can create, import, edit, suspend, deactivate, remove, restore, or change roles on user accounts. Server routes POST /api/v1/college/staff and POST /api/v1/college/staff/:userId/deactivate explicitly reject requests with 403. To request deactivation of an officer in their college, a College Administrator submits a USER_DEACTIVATION governance proposal for System Admin approval.
- Evidence: `backend/src/modules/college/routes.js`, `backend/src/modules/college/service.js`, `backend/src/modules/proposals/service.js`, commit c052e35, commit d2cfba2
- Roles affected: College Admin, System Admin
- Proposed documentation wording: The system shall restrict user account creation, bulk import, profile administration, role assignment, suspension, deactivation, and removal exclusively to System Administrators; College Administrators shall assign only existing officer accounts within their college and submit deactivation proposals for System Administrator approval.
- Needs new/updated items: Update FR-003, replace/amend FR-020, update UC-02 and Figure 3.7

### System Administrator precedence lock prevents College Administrators from overriding admin-locked or admin-deactivated offices
- Category: F
- Status: Live on production
- Documentation reference: FR-019, UC-04
- What the documentation says: FR-019 and UC-04 allow a College Administrator to create, configure, and deactivate offices of their college without precedence restrictions.
- What the system does: office.is_locked_by_admin, deactivated_by, and deactivated_reason enforce System Admin precedence: when a System Administrator locks or deactivates an office, the College Administrator cannot edit, deactivate, or reactivate that office (rejected server-side with 403/409). Deactivation also requires a written reason and is blocked whenever open PENDING/WAITING clearance tasks exist in that office (strand guard).
- Evidence: `backend/src/modules/college/service.js`, `backend/src/modules/admin/officeService.js`, `backend/src/db/migrations.js`, commit c052e35, commit d2cfba2
- Roles affected: College Admin, System Admin
- Proposed documentation wording: The system shall allow College Administrators to create, edit, and deactivate offices of their own college with a mandatory deactivation reason, except that any office locked or deactivated by a System Administrator shall be protected from college-level modification or reactivation, and no office with open clearance tasks may be deactivated.
- Needs new/updated items: Update FR-019, UC-04, and Office entity attributes

### Returned request resubmission locks edits strictly to officer-selected correctable items
- Category: F
- Status: Live on production
- Documentation reference: FR-076, UC-16
- What the documentation says: After a return, the student corrects the information or documents concerned and resubmits to the returning office.
- What the system does: When returning a task, the officer selects specific correctable_item entries. On resubmission, filterEditableResubmitFields() in requests/service.js strips any submitted field key not explicitly included in those selected correctable items, preventing students from silently altering already-approved sections of the form.
- Evidence: `backend/src/modules/requests/service.js`, `frontend/src/features/student/CorrectResubmitPage.jsx`, `docs/03_DATABASE_SCHEMA.sql`
- Roles affected: Student, Officer
- Proposed documentation wording: The system shall restrict student edits during resubmission of a returned request strictly to the specific fields or document requirements marked as correctable by the returning officer, preserving all other previously submitted values.
- Needs new/updated items: Update FR-076, UC-16, and add CorrectableItem class

### Acting-role-only permission evaluation and sign-in denial for invalid, conflicting, or incomplete role assignments
- Category: F
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: permissionService.js resolves a single acting role per request (never taking the union of permissions across multiple role assignments). Additionally, validateResolvedRoleIntegrity() in sessionService.js rejects sign-in and session loading with HTTP 403 if an account holds an unrecognized role code, holds both Student and Staff roles simultaneously (ROLE_CONFLICT), or lacks required backing data (missing student ID/college/program for Students, missing college for College Admin, or missing/inactive office for Officers: ROLE_INCOMPLETE).
- Evidence: `backend/src/services/permissionService.js`, `backend/src/services/sessionService.js`, `backend/src/middleware/requirePermission.js`, commit 5a0782b, commit 65a4123
- Roles affected: All roles
- Proposed documentation wording: The system shall evaluate authorization strictly against the single role the user is acting under (never the union of multiple roles) and shall refuse access to any account holding conflicting Student and Staff roles, unrecognized roles, or incomplete role-scope records.
- Needs new/updated items: New BR under Authentication and Authorization

### Server-side permission editor safety guards, permanent core locks, and active-work strand guards
- Category: F
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: validateRolePermissionUpdate() enforces strict server-side invariants: (1) approving permissions (APPROVE_RETURN_TASK, VERIFY_PAYMENT_1, VERIFY_PAYMENT_2) can never be granted to System Admin, College Admin, or Student; (2) Students can never receive staff or admin permissions; (3) Platform permissions stay on System Admin and College permissions on College Admin; (4) seven core permissions are permanently locked against removal — MANAGE_ROLES_PERMISSIONS, READ_AUDIT_GLOBAL, MONITOR_AGGREGATES, and MANAGE_ROLE_ASSIGNMENTS on System Admin, MONITOR_COLLEGE_REQUESTS on College Admin, and SUBMIT_REQUEST and VIEW_OWN_REQUESTS on Student; (5) strand guards block removing APPROVE_RETURN_TASK or VIEW_TASK_QUEUE from any role with open tasks or active workflows, and block removing VERIFY_PAYMENT_1 (Campus Police) or VERIFY_PAYMENT_2 (Registrar) while Lost ID workflows or open payment verifications exist; (6) no editable role may be left with zero active permissions.
- Evidence: `backend/src/services/permissionCatalog.js`, `backend/src/modules/admin/rolePermissionsService.js`, commit e99677a, commit 304a2ad, commit 7d1defa
- Roles affected: System Admin
- Proposed documentation wording: The system shall enforce server-side role-permission invariants preventing approving permissions on non-officer roles, preventing staff permissions on students, permanently locking core home-access and recovery permissions on System Administrator, College Administrator, and Student roles, and blocking removal of task-queue, approval, or payment-verification permissions whenever active workflows or open tasks depend on that role.
- Needs new/updated items: New BRs under Authorization & Role Governance

### Strict recipient email allowlist, no redirection, and permanent email reservation on removed accounts
- Category: F
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: emailAdapter.js permits only exact @aau.edu.et recipients in production (*@resend.dev additionally allowed only in non-production for automated tests) with zero recipient redirection, rejecting the entire message if any to/cc/bcc address fails validation. Separately, soft-removed accounts (status = REMOVED) retain their university_email row so the address cannot be silently reused by a new account (requiring an explicit audited Restore instead), and System Admin accounts are protected against self-suspension, self-deactivation, self-removal, and deactivating/removing the last active System Administrator.
- Evidence: `backend/src/services/emailAdapter.js`, `backend/src/modules/admin/usersService.js`, commit 2e9537a, commit 5a0782b
- Roles affected: System, System Admin
- Proposed documentation wording: The system shall send production emails exclusively to validated university domain addresses (@aau.edu.et) without recipient redirection, reserve email addresses of soft-removed accounts against accidental reuse, and prevent any System Administrator from disabling their own account or the last active System Administrator.
- Needs new/updated items: New BRs under Identity & Email Safety

### Request attachments and payment receipts restricted exclusively to owning student and assigned office officers
- Category: F
- Status: Live on production
- Documentation reference: none
- What the documentation says: nothing
- What the system does: GET /api/v1/files/:fileId serves non-photo request files (supporting documents and payment receipts) strictly to the owning Student or an Office Officer whose office has an active task on that request — returning 404 Not Found to System Administrators, College Administrators, unrelated offices, and other students.
- Evidence: `backend/src/modules/files/service.js`, `backend/src/modules/files/repo.js`
- Roles affected: Student, Officer, College Admin, System Admin
- Proposed documentation wording: The system shall restrict downloads of uploaded supporting documents and payment receipts strictly to the submitting student and officers of offices assigned to that request, denying access to System Administrators, College Administrators, and unrelated users.
- Needs new/updated items: New BR under Privacy & Document Access

## 9. Suggested new requirement IDs

Continuing cleanly from the highest existing numbers in `Final (4).docx` (`FR-135`, `NFR-013`, `BR-077`, `UC-52`, `UI-10`):

| Proposed ID | Title | Target documentation section |
| --- | --- | --- |
| FR-136 | Server-Side Active Sessions and Device Management | §2.3.1 (A) |
| FR-137 | Per-User Self-Scoped Activity History (My Activity) | §2.3.1 (M) |
| FR-138 | Privacy-Preserving Authentication & Global Audit View Logging | §2.3.1 (M) |
| FR-139 | Full-Field Role Change, Soft Account Removal, and Audited Restoration | §2.3.1 (A, B) |
| FR-140 | Academic Structure Hierarchy Management (System Admin) & Read-Only View (College Admin) | §2.3.1 (B, C) |
| FR-141 | Read-Only College People Directory and Audited Export | §2.3.1 (C) |
| FR-142 | University-Wide and College Office Management with Same-Type Officer Moves | §2.3.1 (B, C) |
| FR-143 | Database-Driven Role Permission Matrix Editor with Reset and Enforcement Switch | §2.3.1 (B) |
| FR-144 | Aggregate-Only Completed Clearances Summary for System Administrators | §2.3.1 (B, M) |
| FR-145 | College Governance Proposals and Student Reports Inbox | §2.3.1 (B, C) |
| FR-146 | Universal Profile Photo Upload, Processing, and Role-Scoped Visibility | §2.3.1 (A, L) |
| FR-147 | System Admin Storage Quota Monitoring and Orphaned Object Cleanup | §2.3.1 (B) |
| FR-148 | Signed Email Bounce/Complaint Webhooks and Admin Delivery Log Controls | §2.3.1 (B, K) |
| FR-149 | Role-Based First-Sign-In Welcome, Optional Invite, and Reactivation Emails | §2.3.1 (A, K) |
| FR-150 | Interactive Notification Bell Immediate-Read and Unread Badge Synchronization | §2.3.1 (H, K) |
| FR-151 | Public Help, Accessibility, and Privacy Pages | §2.3.1 (O) |
| BR-078 | Global Audit Log Restricted Exclusively to System Administrators | §3.2.2 (M) |
| BR-079 | User Account Lifecycle Authority Restricted to System Administrators | §3.2.2 (B) |
| BR-080 | System Administrator Precedence Lock on Clearing Offices | §3.2.2 (B) |
| BR-081 | Office and Role Strand Protection Against Unstaffed Open Tasks or Active Workflows | §3.2.2 (C) |
| BR-082 | Officer Moves Restricted to Matching Office Types (Role Change Required Otherwise) | §3.2.2 (C) |
| BR-083 | Acting-Role-Only Permission Checks and Conflicting/Incomplete Role Denial | §3.2.2 (A) |
| BR-084 | Permanent Core Permission Locks and Role-Family Isolation Invariants | §3.2.2 (A) |
| BR-085 | One Pending Governance Proposal per Target (Concurrency-Safe) | §3.2.2 (B) |
| BR-086 | Soft-Removed Account Email Reservation and Last-Active System Admin Protection | §3.2.2 (A, B) |
| BR-087 | Production Email Domain Allowlist (@aau.edu.et) and Bounce/Complaint Suppression | §3.2.2 (L) |
| BR-088 | Selective Field Locking on Returned Request Resubmission | §3.2.2 (F) |
| BR-089 | Request Attachments Restricted Strictly to Owning Student and Assigned Offices | §3.2.2 (M) |
| NFR-014 | Startup Configuration Fail-Fast and Advisory-Locked Background Scheduler | §2.3.2 (D, A) |
| NFR-015 | Memory-Bounded Image Processing (512x512 WebP < 300 KB) and 0.5 GB Host Budget | §2.3.2 (C, F) |
| NFR-016 | Privacy-Minimized Audit Storage (Masked IP, Parsed Browser/OS, Metadata-Only Email Log) | §2.3.2 (A, I) |
| NFR-017 | CSRF Header Guard, Security Headers (CSP/COOP), and Per-Route Rate Limiting | §2.3.2 (A) |
| NFR-018 | Plain-Language Interface Free of Internal Specification Codes and Light/Dark WCAG AA | §2.3.2 (B) |
| UC-53 | Manage Active Sessions and Sign Out Other Devices | §3.2.5 (Table 3.4) |
| UC-54 | View Personal Activity History (My Activity) | §3.2.5 (Table 3.4) |
| UC-55 | Edit and Reset Role Permissions | §3.2.5 (Table 3.4) |
| UC-56 | Submit and Decide College Governance Proposals and Student Reports | §3.2.5 (Table 3.4) |
| UC-57 | Manage Academic Structure Hierarchy | §3.2.5 (Table 3.4) |
| UC-58 | Remove and Restore User Accounts | §3.2.5 (Table 3.4) |
| UC-59 | Browse Read-Only College People Directory | §3.2.5 (Table 3.4) |
| UC-60 | View Aggregate Completed Clearances Summary | §3.2.5 (Table 3.4) |
| UC-61 | Manage Profile Photo (Upload, Replace, Remove) | §3.2.5 (Table 3.4) |
| UC-62 | Inspect Email Delivery Logs and Storage Quota / Orphan Cleanup | §3.2.5 (Table 3.4) |
| UI-11 | Shared User Security, Profile Photo, and My Activity Views (All Authenticated Roles) | §3.2.1 (Table 3.1) |
| UI-12 | System Admin Governance Proposals Inbox, Academic Structure, and Clearance Summary | §3.2.1 (Table 3.1) |

## 10. Data model changes

The documentation (§3.3.2–§3.3.3) defines 36 conceptual classes. The built MySQL 8 database contains **72 physical tables** (60 in `docs/03_DATABASE_SCHEMA.sql` + 12 created by `backend/src/db/referenceSchemaMigrations.js`), **1 view** (`v_active_role_assignment`), and **25 triggers** (immutability + business-rule enforcement).

### New tables not present in the documented class/entity model

| Table(s) | Source | Purpose |
| --- | --- | --- |
| `user_session` | `migrations.js` / `03_DATABASE_SCHEMA.sql` | Server-side active sessions, hashed JWT + 15s previous-token grace window, browser/OS/device, full IP, revocation reason |
| `governance_proposal` | `migrations.js` / `03_DATABASE_SCHEMA.sql` | College-to-System-Admin `USER_DEACTIVATION`, `OFFICE_DEACTIVATION`, and `STUDENT_REPORT` workflow with generated `pending_target_key` unique lock |
| `email_delivery_log` | `migrations.js` / `03_DATABASE_SCHEMA.sql` | Metadata-only email audit & quota log (`SENT`, `FAILED`, `SKIPPED_SUPPRESSED`, `QUEUED_LIMIT`, provider message ID, idempotency key; zero body content) |
| `resend_webhook_event` | `migrations.js` / `03_DATABASE_SCHEMA.sql` | Database-backed Svix webhook deduplication (`UNIQUE(svix_id)`) and bounce/complaint match counters |
| `stored_file_blob` | `03_DATABASE_SCHEMA.sql` | Optional MySQL LONGBLOB fallback backing store when `STORAGE_DRIVER=database` |
| `schema_migration` | `03_DATABASE_SCHEMA.sql` / `permissionMigrations.js` | Idempotent migration version markers (`002` reference data, `003` permissions foundation) |
| `permission`, `role_permission` | `03_DATABASE_SCHEMA.sql` | Normalized permission catalogue (38 codes) and editable role-to-permission join table |
| `role_title` | `03_DATABASE_SCHEMA.sql` | Global and per-college configurable display titles for roles separate from immutable `role_code` |
| `department`, `office_type` | `03_DATABASE_SCHEMA.sql` | Normalized academic departments and canonical office types linking workflow stages to default roles |
| `academic_unit`, `program_offering` | `referenceSchemaMigrations.js` | Flexible parent-child AAU organizational hierarchy (University → College/Institute/School → Center/Department) and multi-modality program offerings |
| `ref_source_register` + 9 `ref_*` tables | `referenceSchemaMigrations.js` | Provenance register + separated lookup tables (`ref_study_level`, `ref_qualification_type`, `ref_delivery_modality`, `ref_study_schedule`, `ref_academic_term_category`, `ref_student_population`, `ref_admission_pathway`, `ref_program_arrangement`, `ref_academic_status`) |
| `import_batch`, `import_row_error` | `03_DATABASE_SCHEMA.sql` | Tracked CSV/XLSX import batches (`COLLEGES`, `PROGRAMS`, `DEPARTMENTS`, `STUDENTS`, `USERS`) and row-level validation errors |
| `form_field_definition`, `document_requirement`, `return_reason_category`, `correctable_item`, `checklist_item`, `task_checklist_answer` | `03_DATABASE_SCHEMA.sql` | Data-driven form field definitions, document rules, structured return reasons, selective resubmission items, and office review checklists |
| `reference_counter`, `request_history`, `task_escalation`, `record_view_log` | `03_DATABASE_SCHEMA.sql` | Sequential reference generators, student-visible timeline events, SLA reminder/overdue logs, and append-only Campus Police photo/receipt access logs |
| `announcement_text`, `announcement_read` | `03_DATABASE_SCHEMA.sql` | Localized announcement text storage and per-user read tracking |
| `record_transfer_item` | `03_DATABASE_SCHEMA.sql` | Batch join table linking `record_transfer` to transferred `college_record` rows (prepared for future handover module) |

### Notable additive columns on existing documented entities

- **`user_account`:** `status` expanded to `ENUM('INVITED','ACTIVE','SUSPENDED','INACTIVE','REMOVED')`; added `google_sub`, `photo_file_id`, `notify_in_app`, `notify_email`, `email_delivery_status`, `email_delivery_note`, `email_delivery_updated_at`, `welcome_email_sent_at`, `sessions_revoked_before`, `removed_at`, `removed_by`, `removed_reason`.
- **`role`:** added `is_approving`, `is_pilot`, `permissions_version`, `updated_at`.
- **`office`:** added `department_id`, `is_locked_by_admin`, `deactivated_by`, `deactivated_reason`.
- **`announcement`:** added `category`, `audience_students`, `audience_staff`, `is_pinned`, `publish_at`, `edited_at`.
- **`uploaded_file`:** added `storage_driver`, `deleted_at`, `replaces_file_id`, `is_current`, `requirement_key`.
- **`notification`:** added `provider_message_id`, `last_error`, `attempts`, `read_at`, `link_path`.
- **`student_profile`:** added `department_id`, `school_unit_id`, `sponsorship_status`, `academic_status`, plus 7 `ref_*` classification code columns.
- **`college`, `department`, `program`:** added provenance and hierarchy columns (`unit_type`, `school_unit_id`, `program_code`, `moe_code`, `name_am`, `qualification_code`, `duration_years`, `source_url`, `verification_status`, `research_notes`).
- **`form_type`:** added `form_no_status` (`CONFIRMED` / `TO_CONFIRM`), `return_limit_days`, `return_limit_field`.

### Documented conceptual classes folded, virtual, or unused at runtime

- **Merged into parent tables (no standalone table):** `CollegeAssignment` / `OfficeAssignment` (stored via `role_assignment.scope_type`), `ReturnReason` (stored on `approval_decision` + `return_reason_category`), `PaymentReceipt` / `TransactionReference` (stored on `payment_record` + `uploaded_file`), `ApprovalMark` / `QRVerificationRecord` (stored inside `completion_document` snapshot JSON + `qr_token`), `UndergraduateRecord` (stored in `college_record`), `TransferAcknowledgement` (stored on `record_transfer`), `AIService` (external service boundary in `geminiService.js`).
- **Schema tables present but unused by any active API/UI (deferred):** `delegation`, `record_transfer`, `record_transfer_item`, `central_archive`.

### Dean of Students as a separate office & Lost ID v2 route (Category B override)
- **Category:** B (Implemented differently — explicit Product Owner override of Final 4)
- **Status:** Built on branch `feat/dean-of-students-office` (not yet pushed)
- **Documentation reference:** `FR-061`, `BR-017`, `UC-08`, `UC-21b`, Role & Office tables
- **What the documentation says:** Final (4) treats Dean of Students and Student Services as a single office (`STUDENT_SERVICES`), with Lost ID starting at Student Services.
- **What the system does:** `DEAN_OF_STUDENTS` ("Dean of Students Office") is a separate college-level office with its own approving role `ROLE_DEAN_OF_STUDENTS_OFFICER` (`APPROVE_RETURN_TASK`, `VIEW_TASK_QUEUE`). Lost ID workflow v2 routes through `Dean of Students -> Library Chief of Circulation (cross-college Library at 6 Kilo serving all colleges) -> Student Business Affairs -> Campus Police -> Registrar`. Undergraduate clearance stays unchanged (Student Services at stage 2). Already-submitted Lost ID v1 requests finish on v1; drafts submitted after migration automatically re-pin to the active v2 workflow. Submission is blocked with a clear message if any required office is missing or has no active officer assigned, and `GET /api/v1/admin/workflows/:typeCode` reports `unreadyColleges`. Creating a cross-college Library office in System Admin Offices automatically registers cross-college routing rules for Lost ID and Graduate clearance.
- **Evidence:** `backend/src/db/deanOfStudentsMigration.js`, `backend/src/db/coreFormCatalogMigration.js`, `backend/src/engine/index.js`, `backend/src/engine/routeResolver.js`, `backend/src/modules/admin/officeService.js`, `frontend/src/features/system-admin/AdminOfficesPage.jsx`, `backend/tests/integration/deanOfStudentsOffice.db.test.js`.

## 11. Open questions for Product Owner decision

1. **Public QR verification fields (`FR-105`, `BR-060`, `UC-25`):** The code currently displays `studentName` and the full `approvals` list (office titles, approver names, dates) on `/verify/:qrToken`, and does not write a lookup audit entry. Should the documentation be updated to match the current verification response, or should the endpoint be tightened to hide personal/approver names and log verification lookups?
2. **Deferred modules in the rewritten documentation:** Should Central Undergraduate Records Handover (`UI-08`), Temporary Delegation (`FR-035`), Kennedy Library Admin (`UI-07`), Interactive Workflow/Cross-College Editors (`FR-013`/`FR-014`), and Amharic/Afaan Oromoo translations (`FR-125`) be moved into Section 1.10.3 ("Future / Deferred Scope") or kept as Phase 2 requirements with an explicit "Planned" status?
3. **Startup migration timing & advisory lock (`server.js`):** Currently `runIdempotentMigrations()` starts asynchronously without `await` before `app.listen()` and without a MySQL advisory lock. If a second container instance is ever run during rolling deploys, should boot migrations be awaited under a MySQL `GET_LOCK` (matching `scheduler.js`) before accepting traffic?
4. **Completion PDFs and S3 object storage (`pdfService.js`):** `fileStorage.js` supports S3 object storage for `uploaded_file` (photos, supporting docs, receipts, knowledge docs), while `pdfService.js` still writes completion PDFs directly to `STORAGE_DIR/pdfs` on local disk. Should completion PDFs also be routed through `fileStorage.js` before switching production to `STORAGE_DRIVER=s3`?
5. **Bug spotted during audit in `fileStorage.js` (`completion_record` typo):** Line 322 of `backend/src/services/fileStorage.js` queries `SELECT pdf_storage_path FROM completion_record` during S3 orphan scanning, whereas the actual schema table is `completion_document` (`pdf_path`). This does not affect production while `STORAGE_DRIVER=local`, but should be fixed in a small code PR before enabling `STORAGE_DRIVER=s3`.
6. **Student pre-deadline reminders (`FR-122`, `BR-027`):** Should automated email/in-app reminders to students before the withdrawal deadline and 14-day return limit be built in a future sprint, or should the documentation specify display-only deadlines on the student side?
7. **Expanded AAU modalities vs pilot routing (`student_profile.modality`):** The reference taxonomy now lists 6+ delivery modalities (`ref_delivery_modality`), while `student_profile.modality` and clearance form routing remain scoped to `REGULAR` and `EVENING`. Should the documentation state that the four core workflows map all modalities onto Regular, Evening, or Graduate routes via `ref_delivery_modality.legacy_modality`?
8. **Formal non-functional test evidence (`NFR-002`, `NFR-003`, `NFR-004`, `NFR-011`):** Should the rewritten document keep the numerical targets (50 concurrent users < 3s, 95% uptime, daily backups with 4h restore, 5-student usability test) as acceptance criteria for Industrial Project II evaluation, or revise them to match the verified Railway trial/free-tier baseline?
