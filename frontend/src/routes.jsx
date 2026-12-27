import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import { RoleGuard } from './auth/RoleGuard.jsx';
import { SignInPage } from './auth/SignInPage.jsx';
import { NoRolePage } from './auth/NoRolePage.jsx';
import { AppShell } from './app-shell/AppShell.jsx';
import { ProfilePage } from './features/shared/ProfilePage.jsx';
import { MyActivityPage } from './features/shared/MyActivityPage.jsx';
import { NotFoundPage } from './features/shared/NotFoundPage.jsx';
import { ChooseFormPage } from './features/student/ChooseFormPage.jsx';
import { StudentDashboardPage } from './features/student/StudentDashboardPage.jsx';
import { RequestStep1Page } from './features/student/RequestStep1Page.jsx';
import { RequestPart1Page } from './features/student/RequestPart1Page.jsx';
import { RequestPart2Page } from './features/student/RequestPart2Page.jsx';
import { RequestReviewPage } from './features/student/RequestReviewPage.jsx';
import { RequestSubmittedPage } from './features/student/RequestSubmittedPage.jsx';
import { RequestsListPage } from './features/student/RequestsListPage.jsx';
import { RequestDetailPage } from './features/student/RequestDetailPage.jsx';
import { CorrectResubmitPage } from './features/student/CorrectResubmitPage.jsx';
import { CompletedRecordPage } from './features/student/CompletedRecordPage.jsx';
import { PaymentEvidencePage } from './features/student/PaymentEvidencePage.jsx';
import { GateDisplayPage } from './features/student/GateDisplayPage.jsx';
import { OfficeDashboardPage } from './features/office/OfficeDashboardPage.jsx';
import { OfficeQueuePage } from './features/office/OfficeQueuePage.jsx';
import { TaskReviewPage } from './features/office/TaskReviewPage.jsx';
import { DecisionRecordedPage } from './features/office/DecisionRecordedPage.jsx';
import { MyDecisionsPage } from './features/office/MyDecisionsPage.jsx';
import { RegistrarRecordsPage } from './features/office/RegistrarRecordsPage.jsx';
import { RegistrarRecordDetailPage } from './features/office/RegistrarRecordDetailPage.jsx';
import { AccessLogPage } from './features/office/AccessLogPage.jsx';
import { CollegeDashboardPage } from './features/college-admin/CollegeDashboardPage.jsx';
import { CollegeAcademicStructurePage } from './features/college-admin/CollegeAcademicStructurePage.jsx';
import { CollegePeoplePage } from './features/college-admin/CollegePeoplePage.jsx';
import { CollegeRequestsPage } from './features/college-admin/CollegeRequestsPage.jsx';
import { CollegeRequestDetailPage } from './features/college-admin/CollegeRequestDetailPage.jsx';
import { CollegeOverduePage } from './features/college-admin/CollegeOverduePage.jsx';
import { CollegeOfficesPage } from './features/college-admin/CollegeOfficesPage.jsx';
import { CollegeStaffPage } from './features/college-admin/CollegeStaffPage.jsx';
import { CollegeProposalsPage } from './features/college-admin/CollegeProposalsPage.jsx';
import { CollegeRecordsPage } from './features/college-admin/CollegeRecordsPage.jsx';
import { CollegeRecordDetailPage } from './features/college-admin/CollegeRecordDetailPage.jsx';
import { ManagedAnnouncementsPage } from './features/college-admin/ManagedAnnouncementsPage.jsx';
import { CollegeSettingsPage } from './features/college-admin/CollegeSettingsPage.jsx';
import { AdminDashboardPage } from './features/system-admin/AdminDashboardPage.jsx';
import { AdminClearanceSummaryPage } from './features/system-admin/AdminClearanceSummaryPage.jsx';
import { AdminCollegesPage } from './features/system-admin/AdminCollegesPage.jsx';
import { AdminOfficesPage } from './features/system-admin/AdminOfficesPage.jsx';
import { AdminAcademicStructurePage } from './features/system-admin/AdminAcademicStructurePage.jsx';
import { AdminUsersPage } from './features/system-admin/AdminUsersPage.jsx';
import { AdminUserImportPage } from './features/system-admin/AdminUserImportPage.jsx';
import { AdminUserDetailPage } from './features/system-admin/AdminUserDetailPage.jsx';
import { AdminAuditPage } from './features/system-admin/AdminAuditPage.jsx';
import { AdminProposalsPage } from './features/system-admin/AdminProposalsPage.jsx';
import { AdminCrossCollegePage } from './features/system-admin/AdminCrossCollegePage.jsx';
import { AdminWorkflowsPage } from './features/system-admin/AdminWorkflowsPage.jsx';
import { AdminWorkflowDetailPage } from './features/system-admin/AdminWorkflowDetailPage.jsx';
import {
  AdminRolesPage,
  AdminTitlesPage,
} from './features/system-admin/AdminManagementPages.jsx';
import {
  AdminImportPage,
  AdminSettingsPage,
} from './features/system-admin/AdminSettingsAndImportPages.jsx';
import { AiKnowledgePage } from './features/system-admin/AiKnowledgePage.jsx';
import { VerifyPage } from './features/public/VerifyPage.jsx';
import { NotificationsPage } from './features/shared/NotificationsPage.jsx';
import { AnnouncementsPage } from './features/shared/AnnouncementsPage.jsx';
import {
  HelpPage,
  AccessibilityPage,
  PrivacyPage,
} from './features/shared/StaticPages.jsx';

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/signin" replace />;
  return <Navigate to={user.homePath || '/access-denied?reason=NO_ROLE'} replace />;
}

function OfficesRouteSwitch() {
  const { user } = useAuth();
  if (user?.primaryRoleCode === 'ROLE_SYSTEM_ADMIN') {
    return <AdminOfficesPage />;
  }
  return <CollegeOfficesPage />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/access-denied" element={<NoRolePage />} />
      <Route path="/help" element={<HelpPage />} />
      <Route path="/accessibility" element={<AccessibilityPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/verify/:qrToken" element={<VerifyPage />} />
      <Route path="/not-found" element={<NotFoundPage />} />

      <Route element={<RoleGuard allowedRoles={['ANY_AUTHENTICATED']} />}>
        <Route element={<AppShell />}>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/my-activity" element={<MyActivityPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/announcements" element={<AnnouncementsPage />} />
        </Route>
      </Route>

      <Route element={<RoleGuard allowedRoles={['ROLE_STUDENT']} />}>
        <Route element={<AppShell />}>
          <Route path="/student" element={<StudentDashboardPage />} />
          <Route path="/student/request" element={<ChooseFormPage />} />
          <Route path="/student/request/:typeCode" element={<RequestStep1Page />} />
          <Route path="/student/requests" element={<RequestsListPage />} />
          <Route path="/student/requests/:requestId" element={<RequestDetailPage />} />
          <Route path="/student/requests/:requestId/record" element={<CompletedRecordPage />} />
          <Route
            path="/student/requests/:requestId/payment/:paymentCode"
            element={<PaymentEvidencePage />}
          />
          <Route path="/student/requests/:requestId/gate" element={<GateDisplayPage />} />
          <Route path="/student/requests/:requestId/edit/part-1" element={<RequestPart1Page />} />
          <Route path="/student/requests/:requestId/edit/part-2" element={<RequestPart2Page />} />
          <Route path="/student/requests/:requestId/edit/review" element={<RequestReviewPage />} />
          <Route path="/student/requests/:requestId/submitted" element={<RequestSubmittedPage />} />
          <Route path="/student/requests/:requestId/correct" element={<CorrectResubmitPage />} />
        </Route>
      </Route>

      <Route element={<RoleGuard allowedRoles={['OFFICE_ROLES']} />}>
        <Route element={<AppShell />}>
          <Route path="/office" element={<OfficeDashboardPage />} />
          <Route path="/office/tasks" element={<OfficeQueuePage />} />
          <Route path="/office/tasks/:taskId" element={<TaskReviewPage />} />
          <Route path="/office/tasks/:taskId/decided" element={<DecisionRecordedPage />} />
          <Route path="/office/decisions" element={<MyDecisionsPage />} />
          <Route path="/office/records" element={<RegistrarRecordsPage />} />
          <Route path="/office/records/:requestId" element={<RegistrarRecordDetailPage />} />
          <Route path="/office/access-log" element={<AccessLogPage />} />
        </Route>
      </Route>

      <Route element={<RoleGuard allowedRoles={['ROLE_COLLEGE_ADMIN']} />}>
        <Route element={<AppShell />}>
          <Route path="/college" element={<CollegeDashboardPage />} />
          <Route path="/college/academic-structure" element={<CollegeAcademicStructurePage />} />
          <Route path="/college/requests" element={<CollegeRequestsPage />} />
          <Route path="/college/requests/:requestId" element={<CollegeRequestDetailPage />} />
          <Route path="/college/overdue" element={<CollegeOverduePage />} />
          <Route path="/college/offices" element={<CollegeOfficesPage />} />
          <Route path="/college/people" element={<CollegePeoplePage />} />
          <Route path="/college/staff" element={<CollegeStaffPage />} />
          <Route path="/college/proposals" element={<CollegeProposalsPage />} />
          <Route path="/college/records" element={<CollegeRecordsPage />} />
          <Route path="/college/records/:recordId" element={<CollegeRecordDetailPage />} />
          <Route
            path="/college/announcements"
            element={<ManagedAnnouncementsPage scopeTitle="College Announcements" />}
          />
          <Route path="/college/settings" element={<CollegeSettingsPage />} />
          <Route path="/college/audit" element={<Navigate to="/access-denied?reason=FORBIDDEN" replace />} />
        </Route>
      </Route>

      <Route element={<RoleGuard allowedRoles={['ROLE_SYSTEM_ADMIN', 'ROLE_COLLEGE_ADMIN']} />}>
        <Route element={<AppShell />}>
          <Route path="/offices" element={<OfficesRouteSwitch />} />
        </Route>
      </Route>

      <Route element={<RoleGuard allowedRoles={['ROLE_SYSTEM_ADMIN']} />}>
        <Route element={<AppShell />}>
          <Route path="/admin" element={<AdminDashboardPage />} />
          <Route path="/admin/clearance-summary" element={<AdminClearanceSummaryPage />} />
          <Route path="/admin/colleges" element={<AdminCollegesPage />} />
          <Route path="/admin/offices" element={<AdminOfficesPage />} />
          <Route path="/admin/academic-structure" element={<AdminAcademicStructurePage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/users/import" element={<AdminUserImportPage />} />
          <Route path="/admin/users/:userId" element={<AdminUserDetailPage />} />
          <Route path="/admin/roles" element={<AdminRolesPage />} />
          <Route path="/admin/titles" element={<AdminTitlesPage />} />
          <Route path="/admin/workflows" element={<AdminWorkflowsPage />} />
          <Route path="/admin/workflows/:typeCode" element={<AdminWorkflowDetailPage />} />
          <Route path="/admin/cross-college" element={<AdminCrossCollegePage />} />
          <Route path="/admin/settings" element={<AdminSettingsPage />} />
          <Route path="/admin/import" element={<AdminImportPage />} />
          <Route path="/admin/ai-knowledge" element={<AiKnowledgePage />} />
          <Route path="/admin/proposals" element={<AdminProposalsPage />} />
          <Route path="/admin/audit" element={<AdminAuditPage />} />
          <Route
            path="/admin/announcements"
            element={<ManagedAnnouncementsPage scopeTitle="University Announcements" />}
          />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/not-found" replace />} />
    </Routes>
  );
}
