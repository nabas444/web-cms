// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminWorkflowDetailPage } from '../../src/features/system-admin/AdminWorkflowDetailPage.jsx';
import { selectComboboxOption } from '../helpers/selectOption.js';

const mockAdminApi = vi.hoisted(() => ({
  getWorkflowDetail: vi.fn(),
  compareWorkflowVersions: vi.fn(),
  previewWorkflowRoute: vi.fn(),
}));

vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);

function renderDetail(path = '/admin/workflows/LOST_ID') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/workflows/:typeCode" element={<AdminWorkflowDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Workflow Studio Phase 2: AdminWorkflowDetailPage (read-only)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminApi.getWorkflowDetail.mockResolvedValue({
      formTypeId: 4,
      typeCode: 'LOST_ID',
      name: 'Lost Student ID',
      purpose: 'Replacement of a lost AAU student ID card.',
      formNoLabel: 'No printed form number',
      totalColleges: 2,
      readyCollegesCount: 1,
      versions: [
        {
          workflowId: 20,
          versionNo: 2,
          status: 'ACTIVE',
          effectiveFrom: '2026-12-27',
          changeNote: 'Separate Dean of Students Office as stage 1',
          stages: [
            {
              stageId: 201,
              sequenceNo: 1,
              officeTypeId: 13,
              officeTypeCode: 'DEAN_OF_STUDENTS',
              officeTypeTitle: 'Dean of Students Office',
              roleCode: 'ROLE_DEAN_OF_STUDENTS_OFFICER',
              roleTitle: 'Dean of Students Officer',
              conditionType: 'ALWAYS',
              conditionLabel: 'Always',
              isMandatory: true,
              isLockedLast: false,
              isDepartmentScoped: false,
              metrics: { pendingCount: 3, avgWaitingHours: 5.5, avgWaitBasis: 'PENDING' },
            },
            {
              stageId: 202,
              sequenceNo: 2,
              officeTypeId: 12,
              officeTypeCode: 'REGISTRAR',
              officeTypeTitle: 'Registrar Office',
              roleCode: 'ROLE_REGISTRAR_OFFICER',
              roleTitle: 'Registrar Officer',
              conditionType: 'ALWAYS',
              conditionLabel: 'Always',
              isMandatory: true,
              isLockedLast: true,
              isDepartmentScoped: false,
              metrics: { pendingCount: 1, avgWaitingHours: 12.0, avgWaitBasis: 'HISTORICAL' },
            },
          ],
        },
        {
          workflowId: 10,
          versionNo: 1,
          status: 'RETIRED',
          effectiveFrom: '2026-01-01',
          changeNote: 'Initial v1 workflow',
          stages: [],
        },
      ],
      stageReadiness: [
        {
          stageId: 201,
          sequenceNo: 1,
          officeTypeCode: 'DEAN_OF_STUDENTS',
          stageTitle: 'Dean of Students Office',
          isDepartmentScoped: false,
          readyCollegesCount: 1,
          totalColleges: 2,
          status: 'PARTIAL',
          unreadyColleges: [
            {
              collegeId: 2,
              collegeCode: 'LAW',
              collegeName: 'School of Law',
              reason: 'NO_ACTIVE_OFFICE',
              details: 'No active office configured',
            },
          ],
        },
      ],
      unreadyColleges: [{ collegeId: 2, collegeCode: 'LAW', collegeName: 'School of Law', missingOffices: [] }],
      previewLookups: {
        colleges: [{ collegeId: 1, code: 'CNCS', name: 'CNCS', campus: '4 Kilo' }],
        departments: [{ departmentId: 10, collegeId: 1, name: 'Information Science' }],
        programs: [{ programId: 100, collegeId: 1, departmentId: 10, name: 'BSc Information Science', level: 'UNDERGRADUATE', modality: 'REGULAR' }],
      },
    });

    mockAdminApi.compareWorkflowVersions.mockResolvedValue({
      summary: { addedCount: 1, removedCount: 1, changedCount: 0, unchangedCount: 1 },
      added: [{ sequenceNo: 1, officeTypeCode: 'DEAN_OF_STUDENTS', officeTypeTitle: 'Dean of Students Office', roleTitle: 'Dean of Students Officer' }],
      removed: [{ sequenceNo: 1, officeTypeCode: 'STUDENT_SERVICES', officeTypeTitle: 'Student Services', roleTitle: 'Student Services Officer' }],
      changed: [],
      unchanged: [],
    });

    mockAdminApi.previewWorkflowRoute.mockResolvedValue({
      typeCode: 'LOST_ID',
      formName: 'Lost Student ID',
      workflowId: 20,
      versionNo: 2,
      workflowStatus: 'ACTIVE',
      context: { collegeCode: 'CNCS', collegeName: 'CNCS', campus: '4 Kilo', departmentName: null, programName: null, isForeign: false },
      canSubmit: true,
      blockers: [],
      steps: [
        {
          stageId: 201,
          sequenceNo: 1,
          officeTypeCode: 'DEAN_OF_STUDENTS',
          stageTitle: 'Dean of Students Office',
          applies: true,
          resolvedOfficeTitle: 'CNCS Dean of Students Office',
          isCrossCollege: false,
          activeOfficerCount: 1,
          readinessStatus: 'READY',
        },
      ],
    });
  });

  it('renders step diagram with metrics, college readiness, read-only route preview, and version comparison', async () => {
    renderDetail();

    expect(await screen.findByText('Dean of Students Office')).toBeInTheDocument();
    expect(screen.getByText('5.5 hrs (active queue)')).toBeInTheDocument();
    expect(screen.getByText('Locked final step')).toBeInTheDocument();

    // College readiness tab
    fireEvent.click(screen.getByRole('tab', { name: /College readiness/i }));
    expect(await screen.findByText(/LAW — School of Law/i)).toBeInTheDocument();

    // Route preview tab
    fireEvent.click(screen.getByRole('tab', { name: /Route preview/i }));
    selectComboboxOption(screen.getByLabelText(/^College/i), '1');
    fireEvent.click(screen.getByRole('button', { name: /Preview resolved route/i }));
    await waitFor(() => {
      expect(mockAdminApi.previewWorkflowRoute).toHaveBeenCalledWith(
        'LOST_ID',
        expect.objectContaining({ collegeId: 1 })
      );
    });
    expect(await screen.findByText(/CNCS Dean of Students Office/i)).toBeInTheDocument();

    // Versions & compare tab
    fireEvent.click(screen.getByRole('tab', { name: /Versions & compare/i }));
    expect(await screen.findByText('+1 added')).toBeInTheDocument();
    expect(screen.getByText('-1 removed')).toBeInTheDocument();
  });
});
