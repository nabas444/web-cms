import { ROLE_CODE, homePathForRole } from '../config/constants.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeBaseUrl(rawBaseUrl) {
  return String(rawBaseUrl || 'http://localhost:5173').replace(/\/+$/, '');
}

/**
 * Role-specific welcome email copy aligned strictly with implemented routes,
 * permissions, and governance boundaries (BR-007, BR-028, BR-050, FR-017).
 * Every canonical role in ROLE_CODE has an explicit entry.
 */
export const ROLE_WELCOME_PROFILES = Object.freeze({
  [ROLE_CODE.STUDENT]: {
    badge: 'Student Portal',
    subject: 'Welcome to the AAU Clearance System — Student Access Ready',
    headline: 'Welcome to AAU Online Student Clearance',
    intro:
      'Your student account is now active in the Addis Ababa University Clearance Management System. You can complete your clearance online from start to finish without paper routing.',
    sectionTitle: 'What you can do in your Student Dashboard',
    highlights: [
      'Start and submit clearance requests for Undergraduate, Evening, Graduate, or Lost Student ID workflows.',
      'Save drafts, upload required supporting documents, and attach payment evidence when requested.',
      'Track each approving office in real time and view your complete clearance progress history.',
      'Review return reasons clearly and resubmit corrected requests if an office asks for updates.',
      'Download your official QR-verified completion PDF once all offices approve, and ask the AAU Clearance Assistant about official procedures.',
    ],
    ctaLabel: 'Open Student Dashboard',
    footerNote:
      'Need help with a clearance procedure? Sign in to use the AAU Clearance Assistant or visit the Help page.',
  },

  [ROLE_CODE.DEPARTMENT_OFFICER]: {
    badge: 'Department Clearance Office',
    subject: 'Welcome to the AAU Clearance System — Department Officer Access',
    headline: 'Your Department Officer Queue Is Ready',
    intro:
      'Your account is now active as an approving Department Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Open your assigned work queue to review incoming student clearance submissions for your department.',
      'Verify departmental obligations and supporting documents attached to each request.',
      'Approve cleared requests or return submissions with a clear reason so students can resolve pending items.',
      'Review your completed decision history and track office turnaround in your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'All approval and return decisions are recorded in the university audit log for transparency and verification.',
  },

  [ROLE_CODE.FACULTY_ADVISOR]: {
    badge: 'Faculty Advisor Office',
    subject: 'Welcome to the AAU Clearance System — Faculty Advisor Access',
    headline: 'Your Faculty Advisor Workspace Is Ready',
    intro:
      'Your account is now active as a Faculty Advisor in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Access student clearance submissions routed to the Faculty Advisor stage in your work queue.',
      'Review academic clearance details and any supporting documentation provided by the student.',
      'Approve cleared submissions or return requests with specific guidance for correction.',
      'Track your past decisions and current queue workload directly from your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Your decisions automatically advance eligible requests to the next required office in the workflow.',
  },

  [ROLE_CODE.ASSOCIATE_DEAN]: {
    badge: 'Graduate Studies & Research',
    subject: 'Welcome to the AAU Clearance System — Associate Dean Access',
    headline: 'Your Associate Dean Clearance Queue Is Ready',
    intro:
      'Your account is now active for the Faculty Associate Dean (Graduate Studies and Research) stage in the AAU Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review graduate clearance submissions routed to your office in the Officer work queue.',
      'Verify graduate academic and research obligations before granting clearance.',
      'Approve completed submissions or return requests with clear reasons for student follow-up.',
      'Review your recorded decisions and workload summary from your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'All approval and return actions are time-stamped and retained in the official clearance history.',
  },

  [ROLE_CODE.LIBRARY_OFFICER]: {
    badge: 'Library Clearance Office',
    subject: 'Welcome to the AAU Clearance System — Library Officer Access',
    headline: 'Your Library Clearance Queue Is Ready',
    intro:
      'Your account is now active as a Library Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Access clearance requests assigned to your Library office queue (college or cross-college scope).',
      'Verify that borrowed books, materials, and library obligations are settled before approval.',
      'Approve cleared students or return requests with clear details of outstanding library items.',
      'Monitor your queue and review your past approval and return decisions from your dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Once approved, each request automatically progresses to the remaining offices in the student workflow.',
  },

  [ROLE_CODE.DEAN_OF_STUDENTS_OFFICER]: {
    badge: 'Dean of Students Office',
    subject: 'Welcome to the AAU Clearance System — Dean of Students Officer Access',
    headline: 'Your Dean of Students Queue Is Ready',
    intro:
      'Your account is now active as a Dean of Students Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review incoming Lost Student ID and student affairs clearance requests in your office queue.',
      'Verify student standing and Dean of Students obligations before approving each task.',
      'Approve cleared requests or return submissions with clear instructions for the student.',
      'Track your decisions and active workload from your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Students are notified automatically whenever you approve or return their clearance task.',
  },

  [ROLE_CODE.STUDENT_SERVICES_OFFICER]: {
    badge: 'Student Services Office',
    subject: 'Welcome to the AAU Clearance System — Student Services Officer Access',
    headline: 'Your Student Services Queue Is Ready',
    intro:
      'Your account is now active as a Student Services Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review incoming student clearance requests in your Student Services work queue.',
      'Verify dormitory, cafeteria, and student service obligations as applicable to each submission.',
      'Approve cleared requests or return submissions with clear instructions for the student.',
      'Track your daily decisions and active workload from your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Students are notified automatically whenever you approve or return their clearance task.',
  },

  [ROLE_CODE.STUDENT_BUSINESS_AFFAIRS_OFFICER]: {
    badge: 'Student Business Affairs',
    subject: 'Welcome to the AAU Clearance System — Student Business Affairs Access',
    headline: 'Your Student Business Affairs Queue Is Ready',
    intro:
      'Your account is now active as a Student Business Affairs Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review student clearance submissions routed to Student Business Affairs in your work queue.',
      'Verify business affairs obligations for Graduate and Lost Student ID clearance workflows.',
      'Approve cleared submissions or return requests with a clear reason for student action.',
      'View your completed decision log and queue status in your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'All decisions are logged automatically and reflected on the student’s live clearance timeline.',
  },

  [ROLE_CODE.FINANCE_OFFICER]: {
    badge: 'Financial Services Office',
    subject: 'Welcome to the AAU Clearance System — Finance Officer Access',
    headline: 'Your Financial Services Queue Is Ready',
    intro:
      'Your account is now active as a Finance Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Access student clearance submissions routed to Financial Services in your work queue.',
      'Verify tuition, fee, or cost-sharing clearance obligations before granting approval.',
      'Approve cleared requests or return submissions with specific details of outstanding balances.',
      'Review your decision history and pending queue from your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Your approval updates the student’s clearance record immediately and notifies the next stage.',
  },

  [ROLE_CODE.BOOKSTORE_OFFICER]: {
    badge: 'Bookstore Clearance Office',
    subject: 'Welcome to the AAU Clearance System — Bookstore Officer Access',
    headline: 'Your Bookstore Clearance Queue Is Ready',
    intro:
      'Your account is now active as a Bookstore Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review clearance requests assigned to the Bookstore stage in your Officer work queue.',
      'Verify university bookstore and textbook return obligations for each student submission.',
      'Approve cleared requests or return submissions with a clear explanation of pending items.',
      'Track your recorded decisions and current workload in your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Each action is recorded in the clearance timeline and notifies the student automatically.',
  },

  [ROLE_CODE.PROPERTY_OFFICER]: {
    badge: 'Property & Stores Office',
    subject: 'Welcome to the AAU Clearance System — Property & Stores Officer Access',
    headline: 'Your Property & Stores Queue Is Ready',
    intro:
      'Your account is now active as a Property and Stores Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review clearance requests routed to Property and Stores in your Officer work queue.',
      'Verify that university property, laboratory items, or issued equipment have been returned.',
      'Approve cleared submissions or return requests with specific details of unreturned items.',
      'Review your decision history and workload metrics directly in your Officer Dashboard.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'Every decision is preserved in the university audit trail for official verification.',
  },

  [ROLE_CODE.CAMPUS_POLICE_OFFICER]: {
    badge: 'Campus Police Office',
    subject: 'Welcome to the AAU Clearance System — Campus Police Officer Access',
    headline: 'Your Campus Police Clearance Queue Is Ready',
    intro:
      'Your account is now active as a Campus Police Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review Lost Student ID and assigned clearance requests in your Campus Police work queue.',
      'Verify Woreda Police payment evidence and approve or return payment submissions with clear feedback.',
      'Access student identification photos strictly during active task review, with full transparency in your personal access log.',
      'Approve cleared requests or return submissions with specific reasons, and review your decision history.',
    ],
    ctaLabel: 'Open Officer Dashboard',
    footerNote:
      'All student photo views and verification decisions are automatically logged for security and compliance.',
  },

  [ROLE_CODE.REGISTRAR_OFFICER]: {
    badge: 'Office of the Registrar',
    subject: 'Welcome to the AAU Clearance System — Registrar Officer Access',
    headline: 'Your Registrar Final-Stage Queue Is Ready',
    intro:
      'Your account is now active as a Registrar Officer in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Your clearance workflow responsibilities',
    highlights: [
      'Review clearance requests at the final Registrar stage once all preceding required offices have approved.',
      'Verify Lost Student ID replacement payment evidence where required before granting final approval.',
      'Grant final clearance approval to automatically issue the student’s QR-verified completion PDF, or return requests with clear reasons.',
      'Browse completed Registrar clearance records, view completion certificates, and review your decision history.',
    ],
    ctaLabel: 'Open Registrar Dashboard',
    footerNote:
      'Final Registrar approval completes the student clearance workflow and enables public QR verification.',
  },

  [ROLE_CODE.COLLEGE_ADMIN]: {
    badge: 'College Administration',
    subject: 'Welcome to the AAU Clearance System — College Administrator Access',
    headline: 'Welcome to Your College Administration Workspace',
    intro:
      'Your account is now active as a College Administrator in the Addis Ababa University Clearance Management System, scoped strictly to your assigned college.',
    sectionTitle: 'What you can manage within your college',
    highlights: [
      'Monitor clearance progress, overdue tasks, and unassigned queues across your college.',
      'Send reminders to approving offices and reassign tasks within your college to prevent delays.',
      'Manage college offices and officer assignments, and browse the read-only College People directory.',
      'File completed college clearance records, publish college-scoped announcements, and review your college audit log and settings.',
    ],
    ctaLabel: 'Open College Dashboard',
    footerNote:
      'Governance note: College Administrator access covers oversight and administration within your college. Individual clearance approvals and returns remain exclusively with assigned approving officers.',
  },

  [ROLE_CODE.SYSTEM_ADMIN]: {
    badge: 'System Administration',
    subject: 'Welcome to the AAU Clearance System — System Administrator Access',
    headline: 'Welcome to AAU Clearance System Administration',
    intro:
      'Your account is now active as a System Administrator in the Addis Ababa University Clearance Management System.',
    sectionTitle: 'Platform administration and governance capabilities',
    highlights: [
      'Manage colleges, departments, academic programs, and cross-college office scopes.',
      'Create, bulk-import (CSV/XLSX), update, suspend, or reactivate user accounts and manage role assignments.',
      'Review the roles and permissions matrix, configure role display titles, and inspect clearance form workflows.',
      'Configure platform settings, manage official AI Clearance Assistant knowledge documents and aggregate usage metrics, publish university-wide announcements, and review the global audit log.',
    ],
    ctaLabel: 'Open System Admin Dashboard',
    footerNote:
      'Governance note: System Administrator access is scoped to platform governance, accounts, and aggregate analytics rather than individual student clearance approvals.',
  },

  [ROLE_CODE.KENNEDY_LIBRARY_ADMIN]: {
    badge: 'Kennedy Library Administration',
    subject: 'Welcome to the AAU Clearance System — Kennedy Library Administrator Account',
    headline: 'Your Kennedy Library Administrator Account Is Active',
    intro:
      'Your account has been activated in the Addis Ababa University Clearance Management System with the Kennedy Library Administrator role.',
    sectionTitle: 'Account overview',
    highlights: [
      'Your account is authenticated using your official @aau.edu.et Google account.',
      'Dedicated Kennedy Library Administrator workspace workflows are scheduled for post-pilot rollout.',
      'Contact the System Administrator if you also require an active Library Officer assignment for live queue review.',
    ],
    ctaLabel: 'Go to AAU Clearance Portal',
    footerNote:
      'If you have questions about your role assignment, please contact the AAU System Administrator.',
  },

  [ROLE_CODE.CENTRAL_RECORDS]: {
    badge: '6 Kilo Main Registrar',
    subject: 'Welcome to the AAU Clearance System — 6 Kilo Main Registrar Account',
    headline: 'Your 6 Kilo Main Registrar Account Is Active',
    intro:
      'Your account has been activated in the Addis Ababa University Clearance Management System with the 6 Kilo Main Registrar role.',
    sectionTitle: 'Account overview',
    highlights: [
      'Your account is authenticated using your official @aau.edu.et Google account.',
      'Central Records transfer workflows are scheduled for post-pilot rollout.',
      'Contact the System Administrator if you also require an active Registrar Officer or College Administrator assignment.',
    ],
    ctaLabel: 'Go to AAU Clearance Portal',
    footerNote:
      'If you have questions about your role assignment, please contact the AAU System Administrator.',
  },
});

const FALLBACK_PROFILE = Object.freeze({
  badge: 'AAU Clearance Portal',
  subject: 'Welcome to the AAU Clearance Management System',
  headline: 'Your AAU Clearance Account Is Active',
  intro:
    'Your account has been activated in the Addis Ababa University Clearance Management System using your official @aau.edu.et Google account.',
  sectionTitle: 'Getting started',
  highlights: [
    'Sign in anytime using your official @aau.edu.et Google account—no separate password is required.',
    'Review your assigned workspace, notifications, and profile settings from the portal.',
  ],
  ctaLabel: 'Open AAU Clearance Portal',
  footerNote:
    'For assistance with your role or access scope, please contact the AAU Office of the Registrar.',
});

function buildAccountDetailRows({
  roleTitle,
  collegeName,
  departmentName,
  programName,
  officeTitle,
  campus,
  studentNumber,
}) {
  const rows = [];
  if (roleTitle) rows.push({ label: 'Assigned Role', value: roleTitle });
  if (studentNumber) rows.push({ label: 'Student ID', value: studentNumber });
  if (officeTitle) rows.push({ label: 'Assigned Office', value: officeTitle });
  if (collegeName) rows.push({ label: 'College', value: collegeName });
  if (departmentName) rows.push({ label: 'Department', value: departmentName });
  if (programName) rows.push({ label: 'Program', value: programName });
  if (campus) rows.push({ label: 'Campus', value: campus });
  return rows;
}

/**
 * Builds personalized AAU-branded HTML + plain-text welcome email content
 * based strictly on the user's backend-verified role and account fields.
 */
export function buildRoleWelcomeEmail({
  roleCode,
  fullName,
  roleTitle = null,
  collegeName = null,
  departmentName = null,
  programName = null,
  officeTitle = null,
  campus = null,
  studentNumber = null,
  dashboardPath = null,
  appBaseUrl = 'http://localhost:5173',
}) {
  const profile = ROLE_WELCOME_PROFILES[roleCode] || FALLBACK_PROFILE;
  const baseUrl = normalizeBaseUrl(appBaseUrl);
  const resolvedPath =
    dashboardPath && dashboardPath.startsWith('/') && !dashboardPath.startsWith('/access-denied')
      ? dashboardPath
      : homePathForRole(roleCode);
  const safePath = resolvedPath.startsWith('/access-denied') ? '/signin' : resolvedPath;
  const dashboardUrl = `${baseUrl}${safePath}`;

  const displayName = String(fullName || 'AAU Member').trim();
  const detailRows = buildAccountDetailRows({
    roleTitle,
    collegeName,
    departmentName,
    programName,
    officeTitle,
    campus,
    studentNumber,
  });

  const textLines = [
    'ADDIS ABABA UNIVERSITY — CLEARANCE MANAGEMENT SYSTEM',
    '====================================================',
    '',
    `Hello ${displayName},`,
    '',
    profile.intro,
    '',
  ];

  if (detailRows.length > 0) {
    textLines.push('Your Account Details:');
    for (const row of detailRows) {
      textLines.push(`- ${row.label}: ${row.value}`);
    }
    textLines.push('');
  }

  textLines.push(`${profile.sectionTitle}:`);
  for (const item of profile.highlights) {
    textLines.push(`• ${item}`);
  }
  textLines.push('');
  textLines.push(`${profile.ctaLabel}: ${dashboardUrl}`);
  textLines.push('');
  textLines.push(profile.footerNote);
  textLines.push('');
  textLines.push('Sign in anytime using your official @aau.edu.et Google account.');
  textLines.push('Addis Ababa University · Office of the Registrar');

  const detailsHtml =
    detailRows.length > 0
      ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;border:1px solid #DBEAFE;border-radius:12px;background-color:#F3F8FE;border-collapse:separate;">
          <tr>
            <td style="padding:16px 20px;">
              <p style="margin:0 0 10px 0;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#10479A;">
                Your Account Details
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                ${detailRows
                  .map(
                    (row, idx) => `
                  <tr>
                    <td style="padding:6px 0;${idx > 0 ? 'border-top:1px solid #E2E8F0;' : ''}font-size:13px;color:#475569;width:38%;vertical-align:top;">
                      ${escapeHtml(row.label)}
                    </td>
                    <td style="padding:6px 0 6px 12px;${idx > 0 ? 'border-top:1px solid #E2E8F0;' : ''}font-size:13px;font-weight:600;color:#0F172A;vertical-align:top;">
                      ${escapeHtml(row.value)}
                    </td>
                  </tr>`
                  )
                  .join('')}
              </table>
            </td>
          </tr>
        </table>`
      : '';

  const highlightsHtml = profile.highlights
    .map(
      (item) => `
        <tr>
          <td style="padding:6px 10px 6px 0;vertical-align:top;width:20px;color:#1963CC;font-size:15px;line-height:1.5;">&#8226;</td>
          <td style="padding:6px 0;vertical-align:top;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(item)}</td>
        </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(profile.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 4px 16px rgba(13,44,97,0.06);">
          <!-- AAU Brand Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#0D2C61 0%,#10479A 60%,#1963CC 100%);background-color:#10479A;padding:28px 28px 24px 28px;color:#FFFFFF;">
              <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#BFDBFE;">
                Addis Ababa University
              </p>
              <p style="margin:4px 0 0 0;font-size:18px;font-weight:700;line-height:1.3;color:#FFFFFF;">
                Student Clearance Management System
              </p>
              <div style="margin-top:14px;">
                <span style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.28);font-size:12px;font-weight:600;color:#FFFFFF;">
                  ${escapeHtml(profile.badge)}
                </span>
              </div>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px 0;font-size:21px;font-weight:700;line-height:1.3;color:#0D2C61;">
                ${escapeHtml(profile.headline)}
              </h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#1E293B;">
                Hello <strong>${escapeHtml(displayName)}</strong>,
              </p>
              <p style="margin:0;font-size:14px;line-height:1.65;color:#334155;">
                ${escapeHtml(profile.intro)}
              </p>

              ${detailsHtml}

              <p style="margin:20px 0 8px 0;font-size:14px;font-weight:700;color:#0D2C61;">
                ${escapeHtml(profile.sectionTitle)}
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                ${highlightsHtml}
              </table>

              <!-- Primary CTA Button -->
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 22px 0;">
                <tr>
                  <td align="center" style="border-radius:999px;background-color:#10479A;">
                    <a href="${escapeHtml(dashboardUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">
                      ${escapeHtml(profile.ctaLabel)} &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 12px 0;font-size:12.5px;line-height:1.6;color:#475569;padding:12px 14px;border-left:3px solid #1963CC;background-color:#F8FAFC;border-radius:0 8px 8px 0;">
                ${escapeHtml(profile.footerNote)}
              </p>

              <p style="margin:16px 0 0 0;font-size:12px;line-height:1.5;color:#64748B;">
                Direct link: <a href="${escapeHtml(dashboardUrl)}" style="color:#10479A;text-decoration:underline;word-break:break-all;">${escapeHtml(dashboardUrl)}</a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:18px 28px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;">
              <p style="margin:0;font-weight:600;color:#334155;">Addis Ababa University · Office of the Registrar</p>
              <p style="margin:4px 0 0 0;">
                Sign in anytime with your official <strong>@aau.edu.et</strong> Google account. This is an automated first-time welcome email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: profile.subject,
    text: textLines.join('\n'),
    html,
    dashboardUrl,
    roleCode,
  };
}

/**
 * Builds the non-blocking "Account Reactivated" email sent when a System Admin
 * reactivates an INACTIVE or SUSPENDED account to ACTIVE.
 * Contains zero tokens, secrets, or passwords.
 */
export function buildAccountReactivatedEmail({
  fullName,
  roleLabel = null,
  appBaseUrl = 'http://localhost:5173',
}) {
  const baseUrl = normalizeBaseUrl(appBaseUrl);
  const signInUrl = `${baseUrl}/signin`;
  const displayName = fullName && String(fullName).trim() ? String(fullName).trim() : 'AAU Member';
  const subject = 'Your AAU Clearance System Account Has Been Reactivated';

  const textLines = [
    `Hello ${displayName},`,
    '',
    'Your Addis Ababa University Student Clearance Management System account has been reactivated and is ready for use.',
    ...(roleLabel ? [`Assigned Role: ${roleLabel}`] : []),
    '',
    `Sign in anytime using your official @aau.edu.et Google account at: ${signInUrl}`,
    '',
    'No password or login token is required or sent by email.',
    '',
    'Regards,',
    'Addis Ababa University · Office of the Registrar',
  ];

  const roleRowHtml = roleLabel
    ? `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 20px 0;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">
          <tr>
            <td style="padding:14px 16px;">
              <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#10479A;">
                Account Summary
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                <tr>
                  <td style="padding:4px 0;font-size:13px;color:#475569;width:38%;vertical-align:top;">Assigned Role</td>
                  <td style="padding:4px 0 4px 12px;font-size:13px;font-weight:600;color:#0F172A;vertical-align:top;">${escapeHtml(roleLabel)}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0 2px 0;border-top:1px solid #E2E8F0;font-size:13px;color:#475569;vertical-align:top;">Account Status</td>
                  <td style="padding:6px 0 2px 12px;border-top:1px solid #E2E8F0;font-size:13px;font-weight:600;color:#15803D;vertical-align:top;">Active</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 4px 16px rgba(13,44,97,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#0D2C61 0%,#10479A 60%,#1963CC 100%);background-color:#10479A;padding:28px 28px 24px 28px;color:#FFFFFF;">
              <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#BFDBFE;">
                Addis Ababa University
              </p>
              <p style="margin:4px 0 0 0;font-size:18px;font-weight:700;line-height:1.3;color:#FFFFFF;">
                Student Clearance Management System
              </p>
              <div style="margin-top:14px;">
                <span style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.28);font-size:12px;font-weight:600;color:#FFFFFF;">
                  Account Reactivated
                </span>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px 0;font-size:21px;font-weight:700;line-height:1.3;color:#0D2C61;">
                Your Account Access Has Been Restored
              </h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#1E293B;">
                Hello <strong>${escapeHtml(displayName)}</strong>,
              </p>
              <p style="margin:0;font-size:14px;line-height:1.65;color:#334155;">
                Your Addis Ababa University Student Clearance Management System account has been reactivated by a System Administrator. You can sign in again right away using your official <strong>@aau.edu.et</strong> Google account.
              </p>
              ${roleRowHtml}
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 20px 0;">
                <tr>
                  <td align="center" style="border-radius:999px;background-color:#10479A;">
                    <a href="${escapeHtml(signInUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">
                      Sign in to AAU Clearance System &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px 0;font-size:12.5px;line-height:1.6;color:#475569;padding:12px 14px;border-left:3px solid #1963CC;background-color:#F8FAFC;border-radius:0 8px 8px 0;">
                No password or login token is required or sent by email. Always verify that you are signing in on the official AAU Clearance System URL.
              </p>
              <p style="margin:14px 0 0 0;font-size:12px;line-height:1.5;color:#64748B;">
                Direct link: <a href="${escapeHtml(signInUrl)}" style="color:#10479A;text-decoration:underline;word-break:break-all;">${escapeHtml(signInUrl)}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;">
              <p style="margin:0;font-weight:600;color:#334155;">Addis Ababa University · Office of the Registrar</p>
              <p style="margin:4px 0 0 0;">
                This is an automated account status notification from the AAU Clearance Management System.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html, signInUrl };
}

/**
 * Builds the account-ready invitation email (no password or secret token is ever sent).
 */
export function buildWelcomeInviteEmail({ fullName, roleLabel, appBaseUrl }) {
  const baseUrl = String(appBaseUrl || '').replace(/\/$/, '');
  const signInUrl = baseUrl ? `${baseUrl}/signin` : '/signin';
  return {
    subject: 'Your AAU Clearance System Account is Ready',
    text: [
      `Hello ${fullName},`,
      '',
      `Your Addis Ababa University Student Clearance System account has been prepared (${roleLabel}).`,
      `Sign in anytime using your official @aau.edu.et Google account at: ${signInUrl}`,
      '',
      'No password is required or sent by email.',
      '',
      'Regards,',
      'AAU Office of the Registrar',
    ].join('\n'),
  };
}
