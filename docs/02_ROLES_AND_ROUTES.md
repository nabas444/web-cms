# 02_ROLES_AND_ROUTES: roles, permissions, URLs, screen mapping

Read with `00_OVERVIEW.md`. Role ids and values are those of `00_OVERVIEW.md` section 3. API operations are named by `operationId` in `04_openapi.yaml`. Design PNGs are visual guidance only: where a PNG differs from this file, this file wins and the difference is explained by a Design Corrections Register entry `DC-nn` in `07_DESIGN_TOKENS_AND_COMPONENTS.md`. Appendix A lists every PNG with its exact file name and where it lands.

## 1. Access rules (apply to every route)

1. **Server first.** The frontend guards below only decide what to render. Every API call repeats the check (`x-roles` plus scope). A URL typed by hand for a page the role cannot use ends on the access-denied page; the API would refuse it anyway.
2. **Sign-in state.** Not signed in: any non-public route redirects to `/signin?next=<original path>`. Signed in with no usable assignment (none, expired, deactivated): `/access-denied?reason=NO_ROLE` ("No role is assigned to this account", OFF-01). Signed in but wrong role for the page: `/access-denied?reason=FORBIDDEN`. Unknown path: `/not-found` (DC-28).
3. **Home path** (`SessionUser.homePath`): `ROLE_STUDENT` to `/student`; every office role to `/office`; `ROLE_COLLEGE_ADMIN` to `/college`; `ROLE_SYSTEM_ADMIN` to `/admin`. Path `/` redirects to the home path of the signed-in user, or to `/signin`.
4. **One role at a time.** If a user holds several active assignments, the highest priority decides the home path and header chip: `ROLE_SYSTEM_ADMIN`, then `ROLE_COLLEGE_ADMIN`, then office roles, then `ROLE_STUDENT`. Combinations that are refused by the server: College Administrator with Registrar Officer (FR-042). A role switcher is post-pilot.
5. **Session.** After 30 minutes without an API call the session ends. The app shows the session-timeout dialog on whatever page is open (OFF-13, M-24), keeps no unsaved dialog input, and the single button "Sign in again" goes to `/signin?next=<path>`.
6. **Sidebar shows only what the role can use** (section 4). Hiding is never the security.
7. **Titles are labels.** Role and office titles shown in the header chip, menus and tables come from display titles (`role_title`, `office.title_*`), resolved by the API. The frontend never branches on a title; it branches on `roleCode` and `officeTypeCode`.
8. **Supervisors do not decide.** No page for `ROLE_COLLEGE_ADMIN` or `ROLE_SYSTEM_ADMIN` has an Approve or Return button (BR-007, FR-017). Their pages carry the boundary note "Monitoring only. You cannot approve or return an office task (BR-007, FR-017)." where the PNGs show a boundary banner (DC-14).
9. **Gate Guards have no account and no pages** (BR-005). The gate display belongs to the student's own session; Campus Police is an approving office on the Lost ID route, not a gate guard (FR-082).
10. **Own college and modality restriction** (BR-052). A student may only request clearance matching their own college and modality; the server blocks any other request. Student status changes (drop, withdrawal, graduation, leaving) are managed by the College Administrator and reported to the System Administrator, who applies them.
11. **Report UI numbering (Table 3.1):** `UI-01` Student Portal, `UI-02` System Administrator (incl. AI Knowledge Management), `UI-03` College Administrator, `UI-04` Office Management, `UI-05` Operational Officer, `UI-06` Registrar Office, `UI-07` Kennedy Library, `UI-08` Central Records Archive, `UI-09` Public QR Verification, `UI-10` AI Clearance Assistant panel (inside Student Portal).

## 2. Roles

"Scope" is the assignment scope (`role_assignment.scope_type`). "Home" is the landing route.

| Role id | Default title | Kind | Scope | Home | Can do | Cannot do |
|---|---|---|---|---|---|---|
| `ROLE_STUDENT` | Student | Requester | COLLEGE (own) | `/student` | Start, save, submit, cancel and correct own requests of the four types (own college and modality, BR-052); upload documents and payment evidence; see own status, history and Completion Record; show the gate display; read announcements; edit own phone, language and notification settings; ask the AI Clearance Assistant (UI-10, English only, informational, FR-126 to FR-131) | See anyone else's request; request for another college/modality; approve or return anything; upload a photo; get AI decisions or send request data to AI |
| `ROLE_DEPARTMENT_OFFICER` | Department Officer | Office approver | OFFICE (the Department Office of the student's department) | `/office` | See and decide Department tasks of Undergraduate requests; see my decisions; read announcements | See other offices' notes; see data outside the stage's visible fields; act on other departments |
| `ROLE_FACULTY_ADVISOR` | Faculty Advisor | Office approver | OFFICE | `/office` | Decide Faculty Advisor tasks (Evening, Graduate) | Same limits as above |
| `ROLE_ASSOCIATE_DEAN` | Faculty Associate Dean (Graduate Studies and Research) | Office approver | OFFICE | `/office` | Decide Associate Dean tasks (Graduate) | Same limits |
| `ROLE_LIBRARY_OFFICER` | Library Officer | Office approver | OFFICE (College Library Office) or CROSS_COLLEGE (Kennedy Library) | `/office` | Decide Library tasks of the own office; at Kennedy Library also cross-college tasks (Graduate, Lost ID) and, for colleges on the 6 Kilo campus, Undergraduate and Evening | See tasks of other colleges' library offices; act as a college administrator (FR-047) |
| `ROLE_DEAN_OF_STUDENTS_OFFICER` | Dean of Students Officer | Office approver | OFFICE | `/office` | Decide Dean of Students tasks (Lost ID step 1) | Same limits |
| `ROLE_STUDENT_SERVICES_OFFICER` | Student Services Officer | Office approver | OFFICE | `/office` | Decide Student Services tasks (Undergraduate step 2) | Same limits |
| `ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER` | Student Business Affairs Officer | Office approver | OFFICE | `/office` | Decide Student Business Affairs tasks (Graduate, Lost ID) | Same limits |
| `ROLE_FINANCE_OFFICER` | Finance Officer | Office approver | OFFICE (Financial Services or Financial Information Center) | `/office` | Decide finance tasks (Undergraduate for foreign students, Graduate) | Same limits |
| `ROLE_BOOKSTORE_OFFICER` | Bookstore Officer | Office approver | OFFICE | `/office` | Decide Bookstore tasks (Graduate) | Same limits |
| `ROLE_PROPERTY_OFFICER` | Property and Stores Officer | Office approver | OFFICE | `/office` | Decide Property and Stores tasks (Graduate) | Same limits |
| `ROLE_CAMPUS_POLICE_OFFICER` | Campus Police Officer | Office approver | OFFICE | `/office` | Verify the Woreda/Sub-city police receipt (Payment 1) and approve or return the Campus Police task; open the student photo and receipt (every view is logged); read own access log | Verify Payment 2; see other officers' logs |
| `ROLE_REGISTRAR_OFFICER` | Registrar Officer | Office approver (last stage) | OFFICE (the college's Registrar Office) | `/office` | See all requests at the Registrar stage of the own college including those still waiting (read-only); approve and complete only when every mandatory earlier task is approved; verify Payment 2 (Lost ID); search and open completed records of the own college | Approve while an earlier mandatory task is pending or returned (BR-028, BR-050); administer the college (BR-012); verify Payment 1 |
| `ROLE_COLLEGE_ADMIN` | College Administrator | Supervisor | COLLEGE (own) | `/college` | Monitor all requests of the own college; send reminders; reassign and assign tasks inside an office; create, edit and deactivate offices; create and deactivate officer accounts; search completed records and record completion ("Mark as filed", BR-053); report student status changes (drop, withdrawal, graduation, leaving) to System Administrator (BR-052); edit permitted labels and the Lost ID fee of the own college; read the own college's audit log; publish college announcements | Approve or return a task; see or change another college; change routes, waiting times or settings; edit history or audit; act as Kennedy Library administrator |
| `ROLE_SYSTEM_ADMIN` | System Administrator | Supervisor | GLOBAL | `/admin` | Register colleges, programs, departments; create College Administrators; create users and assign roles; apply student status and sponsorship changes (FR-053, BR-052); edit display titles, form workflows, cross-college rules and platform settings; import colleges, programs, departments and students; manage AI Knowledge Documents and view AI usage (UI-02, UC-52, FR-132 to FR-135); read the global audit log; publish university announcements | Approve or return a task or alter any decision; edit or delete audit records; open request content beyond aggregates; create offices or officers of a college; upload student records to AI File Search |
| `ROLE_KENNEDY_LIBRARY_ADMIN` | Kennedy Library Administrator | Office administrator (post-pilot) | CROSS_COLLEGE | `/office` | Post-pilot: manage Kennedy staff and queue (KEN-04) | Any global or college administration right (FR-048) |
| `ROLE_CENTRAL_RECORDS` | 6 Kilo Main Registrar | Archive custodian (post-pilot) | COLLEGE (held under 6 Kilo College Administrator; no separate custodian office/role, BR-013) | `/central` | Post-pilot: acknowledge incoming transfers, return incomplete transfers with mandatory reason + complaint field (BR-071), search the archive | Approve clearance of other colleges (FR-090) |

## 3. Office roles at a glance (drives configuration and seed)

One generic review layout serves all office roles; only the office name, checklist and visible fields change (OFF-ROLES). The list below is the seed configuration of `workflow_stage.visible_fields` and `checklist_item`. Field keys are the canonical keys of section 7; a key a form does not have is skipped. `ALL` means every field with `show_in_review`.

| Office type | Role | Forms and position | What the officer checks (checklist) | Visible fields | Extra sections |
|---|---|---|---|---|---|
| DEPARTMENT | `ROLE_DEPARTMENT_OFFICER` | Undergraduate, step 1 | No outstanding departmental obligation (project, lab equipment, thesis); last-class date and reason consistent with departmental records; advisor notified of voluntary withdrawal (optional) | full_name, student_number, department, year_class, last_class_date, withdrawal_reason, withdrawal_note | Supporting documents |
| FACULTY_ADVISOR | `ROLE_FACULTY_ADVISOR` | Evening step 1; Graduate step 1 | Student informed me of the intended withdrawal; thesis or research obligations discussed (Graduate); nothing pending that blocks forwarding (Graduate) | full_name, student_number, program, level, clearance_trigger, trigger_date, last_class_date, withdrawal_reason, thesis_status | Optional advisor comment |
| ASSOCIATE_DEAN | `ROLE_ASSOCIATE_DEAN` | Graduate step 2 | Graduate studies sign-off; advisor decision seen | same as FACULTY_ADVISOR | Advisor status (status only) |
| DEAN_OF_STUDENTS | `ROLE_DEAN_OF_STUDENTS_OFFICER` | Lost ID step 1 | Dean of Students obligations cleared | full_name, student_number, college, year_class | none |
| STUDENT_SERVICES | `ROLE_STUDENT_SERVICES_OFFICER` | Undergraduate step 2 | Student-services obligations cleared | full_name, student_number, college, year_class | none |
| LIBRARY | `ROLE_LIBRARY_OFFICER` | Undergraduate step 3 and Evening step 2 (own college library, or Kennedy for the 6 Kilo campus); Graduate step 3 and Lost ID step 2 (Kennedy, all colleges) | I checked the student's borrowed books by hand outside the system; all books returned, no unpaid fines; books still on loan listed in the return note (optional) | full_name, student_number, department, year_class (own library); full_name, student_number, college, program (Kennedy) | Library note; cross-college notice at Kennedy |
| BOOKSTORE | `ROLE_BOOKSTORE_OFFICER` | Graduate step 4 | Book obligations cleared | full_name, student_number, program | none |
| PROPERTY_STORES | `ROLE_PROPERTY_OFFICER` | Graduate step 5 | Property and equipment returned | full_name, student_number, program | none |
| STUDENT_BUSINESS_AFFAIRS | `ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER` | Graduate step 6; Lost ID step 3 | Business and dormitory obligations cleared | full_name, student_number, college | none |
| FINANCIAL_SERVICES | `ROLE_FINANCE_OFFICER` | Undergraduate step 4, only when `is_foreign` is true | Financial obligations cleared | full_name, student_number, program, is_foreign | none |
| FINANCIAL_INFORMATION_CENTER | `ROLE_FINANCE_OFFICER` | Graduate step 7 | Financial obligations cleared | full_name, student_number, program | none |
| CAMPUS_POLICE | `ROLE_CAMPUS_POLICE_OFFICER` | Lost ID step 4 | Receipt name and details match the student; receipt date is after the declared loss date; compared with the paper receipt where required (manual, optional) | full_name, student_number, college, year_class, lost_date, lost_place | Payment 1 evidence and file; student photo (logged); Return receipt |
| REGISTRAR | `ROLE_REGISTRAR_OFFICER` | Last step of every form | Approvals and evidence are complete and consistent; student identity and form number match the university record; Lost ID: receipt amount and recipient match the configured instructions, transaction id matches the receipt, Payment 1 already verified | ALL | Preceding office approvals (read-only); system check result; Payment 2 evidence (Lost ID) |

Route positions per form are the seed workflows in `08_SEED_DATA_AND_DEMO_SCRIPT.md`; they are data, editable by the System Administrator.

## 4. Navigation per role (sidebar, bottom tabs, drawer)

Labels are i18n keys; the order is fixed. A badge shows a live count. Items marked post-pilot are not rendered.

| Role area | Groups and items |
|---|---|
| Student (desktop sidebar) | Dashboard `/student`; Announcements `/announcements`; Request (expands) with Undergraduate Clearance, Evening Clearance, Graduate Clearance, Lost Student ID (each `/student/request/<TYPE>`); Status Tracking `/student/requests`. Panel trigger: AI Clearance Assistant (UI-10, Phase 11, droppable first). Footer block: Sign out, Help & guide `/help`, collapse. |
| Student (phone) | Bottom tabs: Home `/student`, Request `/student/request`, Status `/student/requests`, Notices `/announcements`, Me `/profile`. Drawer (burger): profile summary, Dashboard, Announcements, Request (four forms), Status Tracking, Sign out, Help. Tabs are hidden inside the form steps, which show a sticky action bar instead (M-08 to M-12). |
| Office (all office roles) | Dashboard `/office`; Task Queue `/office/tasks` (badge = pending count; label "Library Queue" for library offices); My Decisions `/office/decisions`; Announcements `/announcements`. Registrar adds Completed Records `/office/records`. Campus Police adds My Access Log `/office/access-log`. |
| College Administrator | SUPERVISE: Dashboard `/college`; College Requests `/college/requests` (badge = overdue). OFFICES AND PEOPLE: Offices `/college/offices`; Staff & Assignments `/college/staff`. RECORDS: Completed Records `/college/records` (badge = new, not yet filed). COLLEGE: Announcements `/college/announcements`; College Settings `/college/settings`; Audit Log `/college/audit`. Post-pilot items (not rendered): Record Transfer, Handover Log, Reports. |
| System Administrator | PLATFORM: Dashboard `/admin`. ORGANISATION: Colleges `/admin/colleges`; Users & Roles `/admin/users`; Roles & Permissions `/admin/roles`; Display Titles `/admin/titles`. WORKFLOWS: Form Workflows `/admin/workflows`; Cross-College Offices `/admin/cross-college`. CONFIGURATION: Platform Settings `/admin/settings`; Data Import `/admin/import`; AI Knowledge Management `/admin/ai-knowledge` (Phase 10, droppable first). OVERSIGHT: Audit Log `/admin/audit`; Announcements `/admin/announcements`. Post-pilot items (not rendered): Platform Monitoring, Integrations, Global Reports. |

Header (all roles): burger, seal and title, context chip (`SessionUser.headerChip`), language switch (EN active; AM and OM shown disabled in the pilot), bell with unread badge (`SessionUser.unreadNotifications`), avatar menu with My profile, Language, Notification settings (`/profile#notifications`), Help & guide, Sign out (calls `logout`, then goes to `/signin`).

## 5. Route table

Key: **Roles** = who may open the route (`OFFICE` = every role of `OFFICE_ROLES`; `ANY` = any signed-in user; `PUBLIC` = no sign-in). **PNG** = design screen ids (desktop and phone); the exact file names are in Appendix A. **API** = `operationId`s the page calls. **P** = phase that builds it. A `?tab=` value is a query parameter, not a separate route.

### 5.1 Public and shared

| Route | Page | Roles | PNG | API | P | Notes |
|---|---|---|---|---|---|---|
| `/signin` | Landing and sign-in | PUBLIC | OFF-00, M-00 | signInWithGoogle, listDevUsers, devLogin | 2 | One entrance for every role (Google, `@aau.edu.et`). Language switch works before sign-in. Link "Verify a completion document" to `/verify`. Dev picker only when the API allows. |
| `/access-denied` | No role / forbidden | PUBLIC (shown when signed in without access) | OFF-01 | getMe | 2 | `?reason=NO_ROLE` or `FORBIDDEN`; wording per reason; "Contact your College Administrator" and "Back to sign in". |
| `/verify` | How to verify a record | PUBLIC | none (new, DC-28) | none | 6 | Short instructions: scan the QR code or open the printed link. |
| `/verify/:qrToken` | Public verification result | PUBLIC | none (new, DC-28) | verifyRecord | 6 | Shows valid or not found, integrity, reference, form, student name, completion date, approval marks. No sign-in. Rate-limited. |
| `/profile` | My profile | ANY | STU-05, M-05, OFF-12, CA-23, SA-26 | getMyProfile, updateMyProfile, uploadMyPhoto | 2 (photo 6) | Locked record fields and editable settings. Students cannot upload a photo (DC-33). Notification settings are the "Your settings" block (`#notifications`). |
| `/notifications` | All notifications | ANY | M-03 (phone); desktop new (DC-28) | listNotifications, markAllNotificationsRead, markNotificationRead | 6 | The bell panel (STU-03, OFF-10, CA-21, SA-24) is a component showing the latest items and "View all notifications". |
| `/announcements` | Announcements (read) | `ROLE_STUDENT`, OFFICE | STU-02, M-04, OFF-09 | listAnnouncements, markAnnouncementRead | 6 | Tabs All, Deadlines, University, My college (DC-23); Unread filter for staff. College Administrator and System Administrator read announcements on their manage pages. |
| `/help`, `/accessibility`, `/privacy` | Static pages | ANY (also PUBLIC) | none (new, DC-28) | none | 3 | Short fixed text in `en.json`; footer links point here. |
| `/not-found` | Unknown path | ANY | none (new, DC-28) | none | 2 | Link back to the home path. |

Components that are not routes: bell panel (STU-03, OFF-10, CA-21, SA-24), profile menu (STU-04, OFF-11, CA-22, SA-25), language picker sheet (M-06), session-timeout dialog (OFF-13, M-24), navigation drawer (M-02).

### 5.2 Student (`ROLE_STUDENT`)

| Route | Page | PNG | API | P | Notes |
|---|---|---|---|---|---|
| `/student` | Dashboard | STU-01, M-01 | getStudentDashboard | 5 | Deadline reminder from settings; tiles per DC-26; current request with route; latest announcements; "Start a new request" cards for the four types. |
| `/student/request` | Choose a form | M-07 | listForms | 4 | The same page on desktop (the sidebar Request group links directly to step 1 of each form). Shows form number label, office count, suggested form marked. |
| `/student/request/:typeCode` | Step 1: academic context and form description | STU-10, 20, 30, 40; M-08 | getFormDefinition, suggestForm, createRequest | 5 (Evening, Graduate, Lost ID screens 8, 7) | Context comes from the record (DC-03); "Use suggested form" or "Switch form" (any active type, with a warning when it differs from the record). "Next" creates the draft with `createRequest` (or opens the existing draft: `openRequestId`) and goes to Part I. |
| `/student/requests/:requestId/edit/part-1` | Step 2: Part I, student information | STU-11, 21, 31, 41; M-09, M-10, M-14, M-15, M-16 | getMyRequest, saveDraft | 5 | Rendered from `fields` (`section = PART_I`); record fields locked; Save draft, Clear form (clears input values only), Back, Next. Inline errors from the server details. |
| `/student/requests/:requestId/edit/part-2` | Step 3: Part II, offices and documents | STU-12, 22, 32, 42; M-11, M-17 | getMyRequest, uploadRequestDocument, removeRequestDocument, submitPaymentEvidence | 5 (Lost ID Payment 1: 7) | Route table with "Not started" and "Not applicable" states; supporting documents; Lost ID shows Payment 1 evidence (DC-10, DC-32). |
| `/student/requests/:requestId/edit/review` | Step 4: review and submit | STU-13, 23, 33, 43; M-12 | getMyRequest, submitRequest, discardDraft | 5 | Summary from field definitions (DC-01); declaration required (BR-023); checklist "Before you submit" reflects real validation; "Cancel request" here discards the draft (confirm dialog). |
| `/student/requests/:requestId/submitted` | Submission confirmation | STU-14, 24, 34, 44; M-13 | getMyRequest | 5 | Reference number, status In review, first office. |
| `/student/requests` | Status tracking list | STU-50, M-20 | listMyRequests | 5 | `?tab=all|in_review|returned|completed|drafts`; search by reference; filters form and status; row action View, Correct, Download PDF, Continue, Pay. Drafts show no reference. |
| `/student/requests/:requestId` | Request detail | STU-51, M-21 | getMyRequest, getMyRequestHistory, cancelRequest | 5 | `?tab=progress|details|documents|history` (content of the last three: DC-28). Next-step card, completion card, payment action card when `actions.openPayment` is set (DC-32), "Cancel request" while allowed (DC-17). |
| `/student/requests/:requestId/correct` | Correct and resubmit | STU-52, M-22 | getMyRequest, resubmitRequest, uploadRequestDocument | 5 | Shows the office's reason as written; only the listed correct-items are editable (DC-31); resubmits to the same office (BR-032). |
| `/student/requests/:requestId/payment/:paymentCode` | Payment evidence | STU-45, M-18 | getMyPayments, submitPaymentEvidence | 7 | `ID_REPLACEMENT` (Payment 2) and re-upload of a returned `WOREDA_POLICE` receipt. Amount, recipient, account and instructions from configuration (DC-05). |
| `/student/requests/:requestId/gate` | Gate display (Lost ID) | STU-46, M-19 | getGateView | 7 | Phone-sized card; overall status is the request status (DC-21); "Not an approval" notice. |
| `/student/requests/:requestId/record` | Completed record and PDF | STU-53, M-23 | getCompletion, downloadCompletionPdf | 6 | Preview with approver full names and every route step (DC-22); Download PDF; Verify page link; phone: Share verification link. |

Component (not a separate route): **AI Clearance Assistant panel** (`UI-10`, Report Figure 6, Phase 11, droppable first) — slide-over/docked panel inside the Student Portal calling `listChatConversations`, `createChatConversation`, `listChatMessages`, `sendChatMessage`, `archiveChatConversation`. Informational only (BR-072), English only in pilot, shows File Search source titles, redirects status questions to `/student/requests` (BR-074), and falls back to `/help` on limit/unavailability (BR-076).

### 5.3 Office (`OFFICE` roles; scope = the caller's office)

Page variants depend on `officeTypeCode` and the task content; there is one route set.

| Route | Page | PNG | API | P | Notes |
|---|---|---|---|---|---|
| `/office` | Office dashboard | OFF-02 (generic); REG-01 (Registrar); KEN-01 (Kennedy Library); CP-01 (Campus Police) | getOfficeDashboard | 6 (Campus Police 7, Kennedy 8) | KPI tiles come from the API list; counts use the same query as the tabs (DC-26). Overdue banner text from settings (DC-04). |
| `/office/tasks` | Task queue | OFF-03 (generic); REG-02 (Registrar); KEN-02 (Kennedy) | listOfficeTasks | 6 | `?tab=pending|overdue|resubmitted|returned|decided` plus `waiting|payment_2` for the Registrar only (DC-34); Kennedy adds filters owning college and scope tag. |
| `/office/tasks/:taskId` | Task review | OFF-04 (Department); LIB-01 (Library); ADV-01 (Faculty Advisor, Graduate); KEN-03 (Kennedy cross-college); CP-02 (Campus Police, Payment 1); REG-03 (Registrar ready), REG-04 (Registrar blocked), REG-05 (Registrar, Lost ID Payment 2) | getTaskReview, approveTask, returnTask, verifyPaymentAndApprove, returnPaymentEvidence, getReturnOptions, getFile, getStudentPhotoForTask | 6 (payment parts 7) | Dialogs: Approve (OFF-05), Return with reason (OFF-06), Return receipt (CP-03). Approve is disabled with the reason shown when `actions.canApprove` is false. Return needs reason category, written reason and at least one correct-item (DC-31). |
| `/office/tasks/:taskId/decided` | Decision recorded | OFF-07; REG-06 (completed variant) | getTaskReview, getNextTask | 6 | What the system did, "Open next pending task", "Back to queue". Registrar variant shows "Request completed" with Open record and Download PDF (DC-15). |
| `/office/decisions` | My decisions | OFF-08 | listMyDecisions | 6 | `?tab=all|approved|returned`; own decisions only. |
| `/office/access-log` | My access log | CP-04 | listMyAccessLog | 7 | Campus Police only. |
| `/office/records` | Completed records of my college | REG-07 | listRegistrarRecords | 6 | Registrar only; search by reference, official form number or student; type tabs. Export is post-pilot. |
| `/office/records/:requestId` | Completed record detail | REG-08 | getRegistrarRecord, downloadCompletionPdf | 6 | Registrar only. |

### 5.4 College Administrator (`ROLE_COLLEGE_ADMIN`; scope = own college)

| Route | Page | PNG | API | P | Notes |
|---|---|---|---|---|---|
| `/college` | College console | CA-01 | getCollegeDashboard | 9 | KPIs, office performance for every office of the college, "Received from Registrar Office" (record state NEW), announcements. The handover card is post-pilot. |
| `/college/requests` | College requests (monitoring) | CA-02 | listCollegeRequests | 9 | `?tab=all|in_review|overdue|returned|completed`; boundary banner cites BR-007 and FR-017 (DC-14). |
| `/college/requests/:requestId` | Request detail, supervisor view | CA-03 | getCollegeRequest, remindOffice, reassignTask | 9 | Supervisor actions: Send reminder, Reassign, Name a substitute (post-pilot, hidden). Escalation log. |
| `/college/overdue` | Overdue tasks and escalations | CA-04, CA-05 (Reassign dialog) | listOverdueTasks, remindOffice, reassignTask | 9 | Kennedy tasks: Remind only (FR-047). |
| `/college/offices` | Offices | CA-06 | listCollegeOffices | 9 | All offices of the college including Student Services, Finance, Bookstore, Property, Student Business Affairs, Campus Police (DC-12); the "University-wide offices" card of the PNG is removed. |
| `/college/offices/new` and `/college/offices/:officeId/edit` | Create or edit office | CA-07 | createCollegeOffice, updateCollegeOffice, listOfficeTypes, listDepartments | 9 | "Forms handled" is derived and read-only (workflow decides). Droppable (create screens). |
| `/college/offices/:officeId` | Office detail and performance | CA-08 | getCollegeOffice, deactivateCollegeOffice | 9 | Deactivate refused while open tasks exist. |
| `/college/staff` | Staff and assignments | CA-10; dialog CA-09 (Create officer) | listCollegeStaff, createCollegeOfficer, updateCollegeOfficer, deactivateCollegeOfficer, listUnassignedTasks, assignTask | 9 | Role comes from the office; invitation by email; "Auto-balance workload" and "Name a substitute" are post-pilot (hidden). |
| `/college/records` | Completed records | CA-12 | listCollegeRecords | 9 | Filing filter All, New, Filed (the Transferred and Ready states are post-pilot). |
| `/college/records/:recordId` | Completed record review | CA-13 | getCollegeRecord, markRecordFiled, downloadCompletionPdf | 9 | "Mark as filed" is a normal secondary or primary-blue button, never green (DC-15); status stays Completed. Transfer block is post-pilot (hidden). |
| `/college/announcements` | College announcements | CA-18 | listManagedAnnouncements, unpublishAnnouncement, deleteAnnouncementDraft | 9 | Droppable. |
| `/college/announcements/new` and `/college/announcements/:announcementId/edit` | Compose | CA-19 | createAnnouncement, updateAnnouncement, publishAnnouncement | 9 | English only in the pilot; "missing translation" tabs are post-pilot. Droppable. |
| `/college/settings` | College settings | CA-20 | getCollegeSettings, updateCollegeSettings | 9 | Display labels and Lost ID fee, account and instructions (DC-05); college name, code and programs read-only. |
| `/college/audit` | College audit log | none (new, based on SA-22, DC-28) | listCollegeAudit | 9 | Own college only; append-only; no export in the pilot. |

### 5.5 System Administrator (`ROLE_SYSTEM_ADMIN`; scope = global)

| Route | Page | PNG | API | P | Notes |
|---|---|---|---|---|---|
| `/admin` | Platform console | SA-01 | getAdminDashboard | 10 | Aggregates only. Integrations tiles show status derived from one health record (DC-24). |
| `/admin/colleges` | Colleges | SA-03 | listColleges | 10 | Filters campus and status. |
| `/admin/colleges/new` and `/admin/colleges/:collegeId/edit` | Register or edit college | SA-04 | createCollege, updateCollege, createProgram, listPrograms | 10 | Duplicate code message from the API. Campus drives the Kennedy local rule (DC-13). |
| `/admin/colleges/:collegeId` | College detail | SA-05; dialog SA-06 (Create College Administrator) | getCollege, createCollegeAdministrator, deactivateCollege, listDepartments, createDepartment | 10 | "Create College Administrator" only when none is active. |
| `/admin/users` | Users and roles | SA-07; dialog SA-09 (Deactivate) | listUsers, createUser, deactivateUser | 10 | Staff only; students are not listed. |
| `/admin/users/assign` | Assign role and scope | SA-08 | assignRole, updateAssignment, listRoles, listOfficeTypes, listCollegeLookup | 10 | Preview of resulting permissions; refused combinations explained (FR-042). |
| `/admin/roles` | Roles and permissions | SA-10 | getRoleMatrix | 10 | Read-only in the pilot (editor post-pilot). |
| `/admin/titles` | Display titles | SA-11 | listDisplayTitles, setDisplayTitle | 10 | Droppable. |
| `/admin/workflows` | Form workflows | SA-12 | listWorkflows | 10 | Four types; form number label per DC-06. |
| `/admin/workflows/:typeCode` | Workflow editor | SA-13; dialog SA-14 (Publish) | getWorkflow, createWorkflowDraft, updateWorkflowDraft, checkWorkflowDraft, publishWorkflow, getFormTypeConfig, updateFormType | 10 | Read-only active version is mandatory; the editing controls are the droppable part. "Mandatory when it applies" and a read-only scope label (DC-35). |
| `/admin/cross-college` | Cross-college offices | SA-15 | listCrossCollegeScopes, createCrossCollegeScope, updateCrossCollegeScope | 10 | Kennedy Library rules only (DC-12). |
| `/admin/settings` | Platform settings | SA-16 (`?tab=general`), SA-17 (`?tab=reminders`) | getPlatformSettings, updatePlatformSettings | 10 | The PDF template tab (SA-18) is post-pilot and hidden. |
| `/admin/import` | Data import | SA-20 | uploadImport, getImport, commitImport, listImports | 10 | Datasets: colleges, departments, programs, students; preview then import valid rows. |
| `/admin/audit` | Audit log | SA-22 | listAudit | 10 | Append-only. |
| `/admin/announcements` | University announcements | SA-23 | listManagedAnnouncements, createAnnouncement, updateAnnouncement, publishAnnouncement, unpublishAnnouncement, deleteAnnouncementDraft | 10 | Droppable. |
| `/admin/ai-knowledge` | AI Knowledge Management (`UI-02`) | Report Figure 7 (no PNG in design-reference) | listKnowledgeDocuments, createKnowledgeDocument, getKnowledgeDocument, uploadKnowledgeVersion, approveKnowledgeVersion, retryKnowledgeIndexing, retireKnowledgeVersion, getAiUsageSummary | 10 | Droppable first. Upload approved official docs with metadata, poll indexing (`UPLOADED`/`PROCESSING`/`INDEXED`/`FAILED`), replace/retire versions (deletes retired from File Search), monitor usage/failures/tokens (FR-132 to FR-135, UC-52). |

Operations with no page: `getHealth` (liveness check used by setup and monitoring) and `runJobsOnce` (dev-only scheduler trigger used by tests and the demo script).

### 5.6 Post-pilot routes (not built; short specs in `10_POST_PILOT_SPEC.md`)

`/college/transfer` (CA-14, CA-15), `/college/handover-log` (CA-16), `/college/reports` (CA-17), `/college/staff` substitute dialog (CA-11), `/central/incoming`, `/central/incoming/:transferId`, `/central/archive`, `/central/verify` (CAC-01 to CAC-05), Kennedy staff and queue admin (KEN-04), `/admin/monitoring` (SA-02), `/admin/integrations` (SA-19), `/admin/reports` (SA-21), the PDF template tab (SA-18), and the permission-matrix editor (SA-10 editing). Their sidebar items are not rendered.

## 6. Notification links (value stored in `notification.link_path`)

| Type | Recipient | Link |
|---|---|---|
| `NEW_TASK`, `RESUBMITTED`, `REMINDER` | office officers of the task's office | `/office/tasks/:taskId` |
| `OVERDUE_ESCALATION` | College Administrator | `/college/requests/:requestId` |
| `DECISION` (approved) | student | `/student/requests/:requestId` |
| `RETURNED` | student | `/student/requests/:requestId/correct` |
| `PAYMENT_REQUIRED` | student | `/student/requests/:requestId/payment/ID_REPLACEMENT` |
| `PAYMENT_RESULT` | student | `/student/requests/:requestId` (verified) or `/student/requests/:requestId/payment/:paymentCode` (returned) |
| `COMPLETED` | student | `/student/requests/:requestId/record` |
| `COMPLETED` | College Administrator | `/college/records/:recordId` |
| `ANNOUNCEMENT` | audience | `/announcements` (students and office) or `/college/announcements` or `/admin/announcements` |
| `ACCOUNT_EXPIRING` | System Administrator | `/admin/users?status=ACTIVE` |
| `SYSTEM` | System Administrator | `/admin` |

## 7. Canonical form field keys

These keys are the `field_key` values of `form_field_definition` (seeded in `08`), used in `visible_fields`, `request_version.field_data` and validation. Source `RECORD` fields are filled and locked by the server from the student record; `INPUT` fields are typed by the student. Labels shown are English and come from the table row, not from code. The Review page lists every field with `show_in_review`.

| Key | Label (EN) | Input | Source | Forms | Required | Notes |
|---|---|---|---|---|---|---|
| `full_name` | Full name | TEXT | RECORD full_name | all | yes | |
| `student_number` | I.D. No. | TEXT | RECORD student_number | all | yes | Prefix never hard-coded (DC-02) |
| `college` | College | TEXT | RECORD college | all | yes | Evening and Graduate label "Faculty / College" |
| `department` | Department | TEXT | RECORD department | UG, GR | yes | DC-09 |
| `program` | Program | TEXT | RECORD program | EV (label "Major"), GR (label "Program / degree") | yes | |
| `level` | Level | TEXT | RECORD level | GR | yes | |
| `year_class` | Year / Class | TEXT | RECORD year_class | UG, GR, LI | yes | Locked, no chips (DC-03) |
| `semester` | Semester | TEXT | RECORD semester | UG, EV, GR | yes | Locked (DC-03) |
| `is_foreign` | Foreign student | TEXT | RECORD is_foreign | UG | yes | Drives the Financial Services step; derived from administrator-set `sponsorship_status` (`FOREIGN`, `SELF_SPONSORED`, `GOVERNMENT_SPONSORED`, FR-053) |
| `last_class_date` | Last date class attended | DATE | INPUT | UG, EV | yes | Base of the 14-day return limit (UG, EV) |
| `clearance_trigger` | Clearance trigger | SELECT (WITHDRAWAL, GRADUATION) | INPUT | GR | yes | DC-30 |
| `trigger_date` | Last class date / graduation date | DATE | INPUT | GR | yes | Base of the 14-day return limit (GR) |
| `withdrawal_reason` | Reason for withdrawal | SELECT (EMPLOYMENT, TRANSFER, HEALTH, FAMILY, FINANCIAL, OTHER) | INPUT | UG, EV, GR | yes (GR: when `clearance_trigger` = WITHDRAWAL) | |
| `withdrawal_note` | Explain briefly | TEXTAREA (500) | INPUT | UG, EV, GR | when `withdrawal_reason` = OTHER | `required_when` |
| `thesis_status` | Thesis status | SELECT (NOT_APPLICABLE, PROPOSAL_NOT_APPROVED, PROPOSAL_APPROVED, THESIS_SUBMITTED, DEFENDED) | INPUT | GR | yes | DC-11 |
| `lost_date` | Date ID was lost | DATE | INPUT | LI | yes | Payment 1 receipt date must be after it |
| `lost_place` | Place lost | TEXT | INPUT | LI | yes | |
| `previous_id_issue_date` | Previous ID issued on | DATE | INPUT | LI | no | |
| `lost_circumstances` | How was it lost? | TEXTAREA (500) | INPUT | LI | yes | |
| `lost_declaration` | I declare the ID card is truly lost and the information above is correct. | CHECKBOX | INPUT | LI | yes | English in the pilot |

Documents: UG, EV and GR have one optional requirement `last_class_proof` ("Last-class attendance proof"); LI has none (its evidence is the Payment 1 and Payment 2 files). Payment 1 evidence fields (`WOREDA_POLICE`): `receiptNo`, `receiptDate`, `station`, `amountEntered` and a file. Payment 2 evidence fields (`ID_REPLACEMENT`): `transactionId`, `paymentDate`, `amountEntered` and a file.

Return limits: UG and EV 14 days from `last_class_date`; GR 14 days from `trigger_date`; LI none. The value 14 is `form_type.return_limit_days`, configurable.

## Appendix A. Screen index (every design PNG)

Every PNG of the five delivered sets, with its exact file name (`.png`), where it lands, and the route or component that implements it. Routes in `:param` form are those of section 5. Corrections to what a PNG shows are in `07_DESIGN_TOKENS_AND_COMPONENTS.md` (DC-01 to DC-36). The three shared pages repeated in the College Administrator and System Administrator zips (`OFF-00`, `OFF-01`, `OFF-13`) are byte-identical to the office set copies and are listed once. The four `00_Overview_*.png` sheets are montages of the screens below and are not mapped.

### Student desktop (31 files)

| Screen file | Lands on |
|---|---|
| `STU-01_student_dashboard.png` | /student |
| `STU-02_announcements.png` | /announcements |
| `STU-03_notification_panel_bell_open.png` | component: NotificationPanel (bell) |
| `STU-04_profile_menu_sign_out_avatar_open.png` | component: ProfileMenu |
| `STU-05_my_profile.png` | /profile |
| `STU-10_undergraduate_clearance_step_1_academic_context_form_descrip.png` | /student/request/UNDERGRADUATE |
| `STU-11_undergraduate_clearance_part_i_student_information.png` | /student/requests/:requestId/edit/part-1 (UNDERGRADUATE) |
| `STU-12_undergraduate_clearance_part_ii_offices_documents.png` | /student/requests/:requestId/edit/part-2 (UNDERGRADUATE) |
| `STU-13_undergraduate_clearance_review_submit.png` | /student/requests/:requestId/edit/review (UNDERGRADUATE) |
| `STU-14_undergraduate_clearance_submission_confirmation.png` | /student/requests/:requestId/submitted (UNDERGRADUATE) |
| `STU-20_evening_clearance_step_1_academic_context_form_description.png` | /student/request/EVENING |
| `STU-21_evening_clearance_part_i_student_information.png` | /student/requests/:requestId/edit/part-1 (EVENING) |
| `STU-22_evening_clearance_part_ii_offices_documents.png` | /student/requests/:requestId/edit/part-2 (EVENING) |
| `STU-23_evening_clearance_review_submit.png` | /student/requests/:requestId/edit/review (EVENING) |
| `STU-24_evening_clearance_submission_confirmation.png` | /student/requests/:requestId/submitted (EVENING) |
| `STU-30_graduate_clearance_step_1_academic_context_form_description.png` | /student/request/GRADUATE |
| `STU-31_graduate_clearance_part_i_student_information.png` | /student/requests/:requestId/edit/part-1 (GRADUATE) |
| `STU-32_graduate_clearance_part_ii_offices_documents.png` | /student/requests/:requestId/edit/part-2 (GRADUATE) |
| `STU-33_graduate_clearance_review_submit.png` | /student/requests/:requestId/edit/review (GRADUATE) |
| `STU-34_graduate_clearance_submission_confirmation.png` | /student/requests/:requestId/submitted (GRADUATE) |
| `STU-40_lost_student_id_step_1_academic_context_form_description.png` | /student/request/LOST_ID |
| `STU-41_lost_student_id_part_i_student_information.png` | /student/requests/:requestId/edit/part-1 (LOST_ID) |
| `STU-42_lost_student_id_part_ii_offices_documents.png` | /student/requests/:requestId/edit/part-2 (LOST_ID) |
| `STU-43_lost_student_id_review_submit.png` | /student/requests/:requestId/edit/review (LOST_ID) |
| `STU-44_lost_student_id_submission_confirmation.png` | /student/requests/:requestId/submitted (LOST_ID) |
| `STU-45_lost_id_payment_2_id_replacement_fee.png` | /student/requests/:requestId/payment/ID_REPLACEMENT |
| `STU-46_lost_id_status_page_for_gate_inspection_mobile.png` | /student/requests/:requestId/gate |
| `STU-50_status_tracking_list.png` | /student/requests |
| `STU-51_request_detail_progress.png` | /student/requests/:requestId |
| `STU-52_returned_request_correct_resubmit.png` | /student/requests/:requestId/correct |
| `STU-53_completed_request_download_pdf.png` | /student/requests/:requestId/record |

### Student phone (25 files)

| Screen file | Lands on |
|---|---|
| `M-00_sign_in.png` | /signin |
| `M-01_dashboard_home_tab.png` | /student |
| `M-02_navigation_drawer_burger_open.png` | component: navigation drawer |
| `M-03_notifications_bell.png` | /notifications |
| `M-04_announcements_notices_tab.png` | /announcements |
| `M-05_profile_me_tab_with_sign_out.png` | /profile |
| `M-06_language_picker_bottom_sheet.png` | component: language picker sheet (EN only active) |
| `M-07_request_tab_choose_form.png` | /student/request |
| `M-08_undergraduate_step_1_academic_context.png` | /student/request/UNDERGRADUATE |
| `M-09_undergraduate_part_i.png` | /student/requests/:requestId/edit/part-1 (UNDERGRADUATE) |
| `M-10_undergraduate_part_i_validation_errors.png` | /student/requests/:requestId/edit/part-1 (validation-error state) |
| `M-11_undergraduate_part_ii_offices_documents.png` | /student/requests/:requestId/edit/part-2 (UNDERGRADUATE) |
| `M-12_undergraduate_review_submit.png` | /student/requests/:requestId/edit/review |
| `M-13_submission_confirmation.png` | /student/requests/:requestId/submitted |
| `M-14_evening_part_i.png` | /student/requests/:requestId/edit/part-1 (EVENING) |
| `M-15_graduate_part_i_8_office_route_expanded.png` | /student/requests/:requestId/edit/part-1 (GRADUATE) |
| `M-16_lost_id_part_i_with_declaration.png` | /student/requests/:requestId/edit/part-1 (LOST_ID) |
| `M-17_lost_id_part_ii_payment_1_police_receipt.png` | /student/requests/:requestId/edit/part-2 (LOST_ID, Payment 1) |
| `M-18_lost_id_payment_2.png` | /student/requests/:requestId/payment/ID_REPLACEMENT |
| `M-19_lost_id_gate_status_display.png` | /student/requests/:requestId/gate |
| `M-20_status_tracking_list_status_tab.png` | /student/requests |
| `M-21_request_detail_progress.png` | /student/requests/:requestId |
| `M-22_returned_request_correct_resubmit.png` | /student/requests/:requestId/correct |
| `M-23_completed_download_pdf.png` | /student/requests/:requestId/record |
| `M-24_session_timeout_bottom_sheet.png` | component: session-timeout sheet |

### Office (34 files)

| Screen file | Lands on |
|---|---|
| `ADV-01_faculty_advisor_graduate_review.png` | /office/tasks/:taskId (Faculty Advisor, Graduate) |
| `CP-01_campus_police_dashboard_queue.png` | /office (Campus Police) |
| `CP-02_verify_police_receipt.png` | /office/tasks/:taskId (Campus Police, Payment 1) |
| `CP-03_return_receipt_dialog.png` | component: ReturnPaymentDialog |
| `CP-04_campus_police_access_log.png` | /office/access-log |
| `KEN-01_kennedy_dashboard.png` | /office (Kennedy Library) |
| `KEN-02_kennedy_library_queue.png` | /office/tasks (Kennedy Library) |
| `KEN-03_kennedy_cross_college_review.png` | /office/tasks/:taskId (Kennedy cross-college) |
| `KEN-04_kennedy_staff_and_queue_admin.png` | POST-PILOT (Kennedy staff and queue admin) |
| `LIB-01_college_library_task_review.png` | /office/tasks/:taskId (Library) |
| `OFF-00_staff_sign_in_landing.png` | /signin |
| `OFF-01_access_denied_no_role.png` | /access-denied |
| `OFF-02_officer_dashboard.png` | /office (generic office) |
| `OFF-03_task_queue.png` | /office/tasks (generic office) |
| `OFF-04_task_review_department.png` | /office/tasks/:taskId (Department) |
| `OFF-05_approve_confirmation_dialog.png` | component: ApproveDialog |
| `OFF-06_return_with_reason_dialog.png` | component: ReturnDialog |
| `OFF-07_decision_recorded.png` | /office/tasks/:taskId/decided |
| `OFF-08_my_decisions.png` | /office/decisions |
| `OFF-09_announcements.png` | /announcements |
| `OFF-10_notification_panel_bell_open.png` | component: NotificationPanel (bell) |
| `OFF-11_profile_menu_sign_out_avatar_open.png` | component: ProfileMenu |
| `OFF-12_my_profile.png` | /profile |
| `OFF-13_session_timeout.png` | component: SessionTimeoutDialog |
| `OFF-MAP_interface_map.png` | reference sheet (not built) |
| `OFF-ROLES_office_role_matrix.png` | reference sheet (not built); content in section 3 |
| `REG-01_registrar_dashboard.png` | /office (Registrar) |
| `REG-02_registrar_task_queue.png` | /office/tasks (Registrar) |
| `REG-03_registrar_review_ready_to_approve.png` | /office/tasks/:taskId (Registrar, ready) |
| `REG-04_registrar_review_blocked.png` | /office/tasks/:taskId (Registrar, blocked) |
| `REG-05_registrar_lost_id_payment2.png` | /office/tasks/:taskId (Registrar, Lost ID Payment 2) |
| `REG-06_registrar_approval_completed.png` | /office/tasks/:taskId/decided (Registrar, completed) |
| `REG-07_registrar_completed_records.png` | /office/records |
| `REG-08_registrar_record_detail.png` | /office/records/:requestId |

### College Administrator (30 files)

| Screen file | Lands on |
|---|---|
| `CA-01_college_console_dashboard.png` | /college |
| `CA-02_college_requests_monitor.png` | /college/requests |
| `CA-03_request_detail_supervisor_view.png` | /college/requests/:requestId |
| `CA-04_overdue_tasks_escalations.png` | /college/overdue |
| `CA-05_reassign_task_dialog.png` | component: ReassignDialog |
| `CA-06_offices_list.png` | /college/offices |
| `CA-07_create_edit_office_form.png` | /college/offices/new and /college/offices/:officeId/edit |
| `CA-08_office_detail_performance.png` | /college/offices/:officeId |
| `CA-09_create_officer_account_dialog.png` | component: CreateOfficerDialog (on /college/staff) |
| `CA-10_staff_and_assignments.png` | /college/staff |
| `CA-11_name_substitute_dialog.png` | POST-PILOT (substitute dialog) |
| `CA-12_completed_records_college.png` | /college/records |
| `CA-13_completed_record_review.png` | /college/records/:recordId |
| `CA-14_record_transfer_eligibility.png` | POST-PILOT (record transfer) |
| `CA-15_transfer_confirmation_dialog.png` | POST-PILOT (transfer confirmation) |
| `CA-16_handover_log.png` | POST-PILOT (handover log) |
| `CA-17_reports.png` | POST-PILOT (reports) |
| `CA-18_announcements_college.png` | /college/announcements |
| `CA-19_compose_announcement.png` | /college/announcements/new and /:announcementId/edit |
| `CA-20_college_settings.png` | /college/settings |
| `CA-21_notification_panel_bell_open.png` | component: NotificationPanel (bell) |
| `CA-22_profile_menu_sign_out.png` | component: ProfileMenu |
| `CA-23_my_profile.png` | /profile |
| `CA-MAP_college_admin_interface_map.png` | reference sheet (not built) |
| `CA-ROLES_college_admin_scope_reference.png` | reference sheet (not built); content in section 2 |
| `CAC-01_central_incoming_transfers.png` | POST-PILOT (central incoming transfers) |
| `CAC-02_central_receive_review_transfer.png` | POST-PILOT (review transfer) |
| `CAC-03_central_acknowledge_dialog.png` | POST-PILOT (acknowledge dialog) |
| `CAC-04_central_archive_search.png` | POST-PILOT (central archive search) |
| `CAC-05_central_verify_record.png` | POST-PILOT (verify a record) |

### System Administrator (28 files)

| Screen file | Lands on |
|---|---|
| `SA-01_platform_console_dashboard.png` | /admin |
| `SA-02_platform_monitoring.png` | POST-PILOT (platform monitoring) |
| `SA-03_colleges_list.png` | /admin/colleges |
| `SA-04_register_edit_college.png` | /admin/colleges/new and /admin/colleges/:collegeId/edit |
| `SA-05_college_detail.png` | /admin/colleges/:collegeId |
| `SA-06_create_college_administrator_dialog.png` | component: CreateCollegeAdminDialog |
| `SA-07_users_and_roles.png` | /admin/users |
| `SA-08_assign_role_and_scope.png` | /admin/users/assign |
| `SA-09_deactivate_account_dialog.png` | component: DeactivateDialog |
| `SA-10_roles_and_permissions.png` | /admin/roles (read-only in the pilot) |
| `SA-11_display_titles.png` | /admin/titles |
| `SA-12_form_workflows_list.png` | /admin/workflows |
| `SA-13_workflow_editor_undergraduate.png` | /admin/workflows/:typeCode |
| `SA-14_publish_workflow_version_dialog.png` | component: PublishWorkflowDialog |
| `SA-15_cross_college_office_scope.png` | /admin/cross-college |
| `SA-16_platform_settings_general.png` | /admin/settings?tab=general |
| `SA-17_platform_settings_reminders.png` | /admin/settings?tab=reminders |
| `SA-18_platform_settings_pdf_template.png` | POST-PILOT (PDF template tab) |
| `SA-19_integrations.png` | POST-PILOT (integrations) |
| `SA-20_data_import.png` | /admin/import |
| `SA-21_global_reports.png` | POST-PILOT (global reports) |
| `SA-22_audit_log.png` | /admin/audit |
| `SA-23_announcements_global.png` | /admin/announcements |
| `SA-24_notification_panel_bell_open.png` | component: NotificationPanel (bell) |
| `SA-25_profile_menu_sign_out.png` | component: ProfileMenu |
| `SA-26_my_profile.png` | /profile |
| `SA-MAP_system_admin_interface_map.png` | reference sheet (not built) |
| `SA-ROLES_system_admin_scope_reference.png` | reference sheet (not built); content in section 2 |

## Master Prompt Additions (Fixes 3–4)

| Route / Endpoint | Allowed Role(s) | Purpose |
|---|---|---|
| `/admin/clearance-summary` (`GET /api/v1/admin/clearance-summary`) | `ROLE_SYSTEM_ADMIN` | Aggregate-only completed clearance counts by college, form type, and month (no student PII or request rows). |
| `POST /api/v1/admin/users/:userId/email-deliverability` | `ROLE_SYSTEM_ADMIN` | Flag/restore an account's email deliverability (`DELIVERABLE`, `FLAGGED_FAKE`, `BOUNCED`, `COMPLAINED`). |
| `GET /api/v1/admin/users/:userId/email-logs` | `ROLE_SYSTEM_ADMIN` | Metadata-only email delivery history for a user account (never stores body content). |
| `POST /api/v1/admin/email-logs/:emailLogId/resend` | `ROLE_SYSTEM_ADMIN` | Regenerate and resend a failed email delivery record via the Resend HTTPS API. |
| `POST /api/v1/webhooks/resend` | Signed Resend webhook (raw body HMAC-SHA256) | Marks bounced or complained addresses automatically so the system stops sending to them. |

## Fix 5 Additions (Profile Photo & S3 Storage)

| Route / Endpoint | Allowed Role(s) | Purpose |
|---|---|---|
| `POST /api/v1/me/photo` | `ANY_AUTHENTICATED` (all 4 roles) | Upload or replace own profile photo (JPEG/PNG/WebP <= 2 MB, resized to 512x512 WebP < 300 KB, deletes old object, per-user rate limit). |
| `DELETE /api/v1/me/photo` | `ANY_AUTHENTICATED` (all 4 roles) | Remove own profile photo, delete backing object, restore initials avatar. |
| `GET /api/v1/files/:fileId` (`USER_PHOTO`) | Owner, `ROLE_SYSTEM_ADMIN`, own-college `ROLE_COLLEGE_ADMIN`, assigned `OFFICE_ROLES` | Authorized private photo serving (all other roles/colleges/students receive `404`). |
| `GET /api/v1/admin/storage/summary` | `ROLE_SYSTEM_ADMIN` | Total active storage used, 80% warning, and orphaned S3 object report. |
| `POST /api/v1/admin/storage/cleanup-orphans` | `ROLE_SYSTEM_ADMIN` | Safely delete unreferenced orphaned S3 objects older than 1 hour (audited). |

