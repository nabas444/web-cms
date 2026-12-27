// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminCrossCollegePage } from '../../src/features/system-admin/AdminCrossCollegePage.jsx';

const mockAdminApi = vi.hoisted(() => ({
  listCrossCollegeScopes: vi.fn(),
  getCrossCollegeCoverage: vi.fn(),
  createCrossCollegeRule: vi.fn(),
  updateCrossCollegeRule: vi.fn(),
  setCrossCollegeRuleStatus: vi.fn(),
  setupStandardKennedyRules: vi.fn(),
}));

vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AdminCrossCollegePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Workflow Studio Phase 1: AdminCrossCollegePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminApi.listCrossCollegeScopes.mockResolvedValue({
      rules: [
        {
          scopeId: 1,
          officeId: 99,
          officeTitle: 'Kennedy Library',
          officeStatus: 'ACTIVE',
          officeScopeType: 'CROSS_COLLEGE',
          formTypeId: 4,
          typeCode: 'LOST_ID',
          formName: 'Lost Student ID',
          officeTypeId: 4,
          officeTypeCode: 'LIBRARY',
          officeTypeTitle: 'Library Office',
          appliesTo: 'ALL_COLLEGES',
          campus: null,
          status: 'ACTIVE',
          activeOfficerCount: 0,
          warnings: ['NO_ACTIVE_OFFICER'],
        },
      ],
      lookups: {
        crossCollegeOffices: [
          {
            officeId: 99,
            title: 'Kennedy Library',
            status: 'ACTIVE',
            officeTypeId: 4,
            officeTypeCode: 'LIBRARY',
            officeTypeTitle: 'Library Office',
            activeOfficerCount: 0,
          },
        ],
        officeTypes: [{ officeTypeId: 4, typeCode: 'LIBRARY', defaultTitle: 'Library Office' }],
        forms: [{ formTypeId: 4, typeCode: 'LOST_ID', name: 'Lost Student ID' }],
        campuses: ['4 Kilo', '6 Kilo'],
      },
    });
    mockAdminApi.getCrossCollegeCoverage.mockResolvedValue({
      colleges: [
        { collegeId: 1, code: 'CNCS', name: 'CNCS', campus: '4 Kilo' },
        { collegeId: 2, code: 'CSS', name: 'CSS', campus: '6 Kilo' },
      ],
      forms: [
        {
          formTypeId: 4,
          typeCode: 'LOST_ID',
          name: 'Lost Student ID',
          versionNo: 2,
          stages: [
            {
              stageId: 2,
              sequenceNo: 2,
              officeTypeId: 4,
              officeTypeCode: 'LIBRARY',
              stageTitle: 'Library Chief of Circulation',
              conditionType: 'ALWAYS',
              cells: [
                {
                  collegeId: 1,
                  collegeCode: 'CNCS',
                  officeId: 99,
                  officeTitle: 'Kennedy Library',
                  isCrossCollege: true,
                  activeOfficerCount: 1,
                  warning: null,
                },
                {
                  collegeId: 2,
                  collegeCode: 'CSS',
                  officeId: 99,
                  officeTitle: 'Kennedy Library',
                  isCrossCollege: true,
                  activeOfficerCount: 1,
                  warning: null,
                },
              ],
            },
          ],
        },
      ],
    });
    mockAdminApi.setupStandardKennedyRules.mockResolvedValue({
      dryRun: true,
      kennedyOffice: { officeId: 99, title: 'Kennedy Library', activeOfficerCount: 1 },
      plannedRules: [
        {
          formTypeId: 4,
          typeCode: 'LOST_ID',
          formName: 'Lost Student ID',
          appliesTo: 'ALL_COLLEGES',
          campus: null,
          action: 'CREATE',
        },
      ],
      affectedColleges: [
        {
          formTypeCode: 'UNDERGRADUATE',
          formName: 'Undergraduate Clearance',
          collegeId: 2,
          collegeCode: 'CSS',
          collegeName: 'CSS',
          campus: '6 Kilo',
          beforeOfficeTitle: 'CSS Library',
          afterOfficeTitle: 'Kennedy Library',
        },
      ],
      warnings: [],
    });
  });

  it('shows warning badges, switches to Coverage grid, and previews Kennedy rules with affected colleges before confirming', async () => {
    renderPage();

    expect((await screen.findAllByText('Kennedy Library')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('No active officer').length).toBeGreaterThan(0);

    // Switch to Coverage Grid tab
    fireEvent.click(screen.getByRole('tab', { name: /Coverage grid/i }));
    expect(await screen.findByText('2. Library Chief of Circulation')).toBeInTheDocument();
    expect(screen.getByText('CNCS')).toBeInTheDocument();

    // Open Standard Kennedy Rules preview modal
    fireEvent.click(screen.getByRole('button', { name: /Set up standard Kennedy rules/i }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Colleges whose routing will change \(1\)/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/CSS Library/)).toBeInTheDocument();

    // Confirm and apply
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm and apply rules/i }));
    await waitFor(() => {
      expect(mockAdminApi.setupStandardKennedyRules).toHaveBeenCalledWith({
        dryRun: false,
        officeId: 99,
      });
    });
  });
});
