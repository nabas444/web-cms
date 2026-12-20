# AAU Clearance Management System — Role Permission Matrix

This document is the reconciled permission matrix for the five operational roles in the AAU Clearance Management System, aligned with the approved role hierarchy (**System Admin → College Admin → Office Officers & Registrar → Students**), the amended office-management rule, and the profile-photo visibility policy.

## 1. Core Role Boundaries

- **System Admin (`ROLE_SYSTEM_ADMIN`)**: Owns platform configuration, colleges/academic structure, offices across all colleges, user identities, role assignments, and account status/revocation. Sees aggregate clearance statistics and account directories only — never views individual student clearance request details, supporting documents, or payment receipts, and never approves or declines any clearance task.
- **College Admin (`ROLE_COLLEGE_ADMIN`)**: Supervises one assigned college only (out-of-scope records return `404`). Manages offices of their own college (unless locked or deactivated by the System Admin) and assigns/removes existing own-college officer accounts. Cannot create, import, edit, suspend, or reset user accounts; cannot approve or return clearance tasks; cannot create colleges, departments, or programs.
- **Office Officer (Department, Library, Financial Services, Student Services, Campus Police, Cross-College offices)**: Reviews and approves or returns clearance tasks routed to their assigned office(s) in strict sequential order.
- **Registrar (`ROLE_REGISTRAR_OFFICER`)**: Acts as the final sequential approving office for their college and accesses completed clearance records/PDFs for their college.
- **Student (`ROLE_STUDENT`)**: Submits, tracks, corrects/resubmits, and cancels their own clearance requests, uploads supporting documents / payment evidence, and downloads their own completed clearance record/PDF.

## 2. Reconciled Capability Matrix

| Capability | Student | Office Officer | Registrar | College Admin | System Admin | Implementation Status |
|---|---|---|---|---|---|---|
| Read own request files | Yes | N/A | N/A | N/A | N/A | Enforced (`files/service.js`) |
| Supporting documents of a request | Own only | Active task on request *(per-stage visibility refinement in Fix 13)* | Own college (via task) | Currently `404` *(read-only own-college review in Fix 13)* | No (`404`) | Stricter than baseline until Fix 13 unified file policy |
| Payment evidence | Own only | Active task on request; every view logged *(verifying office-type tightening in Fix 13)* | Active task; every view logged | No (`404`) | No (`404`) | Enforced (`files/service.js` + `receipt_view_log`) |
| Own profile photo (upload, replace, remove) | Yes | Yes | Yes | Yes | Yes | Live (Fix 5) |
| View other users' profile photos | No (`404`) | Students with task at officer's office only | Students with task at office only | Own-college students/staff only (never System Admins) | Yes (directory & detail) | Live (Fix 5) |
| Completion record and PDF | Own only | No | Own college | Own college | No (`404`) | Enforced |
| Approve or return a task | No | Own office (sequential gating enforced) | Own office (final gate) | No (remind or reassign only) | No (never approves) | Enforced |
| Approve own request | N/A | Blocked *(student/staff separation in Fix 7 + explicit self-check in Fix 13)* | Blocked *(Fix 7 + Fix 13)* | N/A | N/A | Scheduled in Fix 7 & Fix 13 |
| Reassign a task | No | No | No | Own college only | No | Enforced (`POST /college/tasks/:id/reassign`) |
| Create / edit / deactivate offices | No | No | No | Own college only (cannot override System Admin lock) | Any college (can lock/unlock) | Live (Fix 6) |
| Assign, switch, or remove officers | No | No | No | Own college only (existing own-college officers) | Yes (any office) | Live (Fix 6) |
| Create / edit / import user accounts | No | No | No | No (`403`) | Yes | Enforced |
| Change user role / remove account (soft delete) | No | No | No | No (`403`) | Yes | Full role fields & soft-delete removal in Fix 7 |
| Deactivate a user account | No | No | No | Proposal only *(scheduled in Fix 11)* | Yes, directly | System Admin live; College Admin proposals in Fix 11 |
| View students | N/A | Per-stage fields only | Own college | Own college, read-only *(Student Reports in Fix 11)* | All (account directory only) | Live; Student Reports in Fix 11 |
| Create / edit colleges, departments, programs | No | No | No | No (read-only view of own college) | Yes | Enforced |
| Announcements (publish / edit / schedule) | Read published for audience | Read published for audience | Read published for audience | Manage own college only | Manage global or any college | Live (Fix 12) |
| Global Audit Log | Own activity only | Own activity only | Own activity only | Own college audit only | Global ledger | Enforced (verified in Fix 9) |

## 3. Enforcement Principles

1. **Server-side only**: Every scope and role check is derived from the authenticated database session (`user_account` + active `role_assignment`), never from client-supplied IDs or hidden UI controls.
2. **404 for out-of-scope resources**: Cross-college and cross-user lookups return `404 Not Found` rather than leaking existence.
3. **Permanent audit trail**: Account, role, office, academic structure, announcement, and proposal mutations write structured before/after records to the append-only `audit_log`.
4. **Officer assignment & strand protection (Fix 11)**: Moving an officer is restricted to active offices of the exact same office type. Removing, moving, or deactivating the last active officer of an office with open (`PENDING`/`WAITING`) tasks is rejected unless a replacement officer is supplied; departing officers' claimed open tasks return to the office pool (`officer_id = NULL`).
5. **Proposals & Student Reports (Fix 11)**: College Administrators cannot directly deactivate user accounts; they submit `USER_DEACTIVATION`, `OFFICE_DEACTIVATION`, or `STUDENT_REPORT` items to the System Admin inbox (`/admin/proposals`). At most one `PENDING` proposal per target is enforced by a database unique constraint (`uq_gp_pending_target`). Student reports are visible only to the submitting College Admin and System Admins.
