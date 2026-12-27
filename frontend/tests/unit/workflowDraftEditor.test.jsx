// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkflowDraftEditor } from '../../src/features/system-admin/WorkflowDraftEditor.jsx';
import { selectComboboxOption } from '../helpers/selectOption.js';

const mockAdminApi = vi.hoisted(() => ({
  updateWorkflowDraftStages: vi.fn(),
  checkWorkflowDraft: vi.fn(),
  publishWorkflowDraft: vi.fn(),
  discardWorkflowDraft: vi.fn(),
}));

vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);

describe('Workflow Studio Phase 3: WorkflowDraftEditor', () => {
  const DRAFT = {
    workflowId: 50,
    versionNo: 3,
    status: 'DRAFT',
    stages: [
      {
        stageId: 1,
        sequenceNo: 1,
        officeTypeId: 1,
        officeTypeCode: 'DEPARTMENT',
        officeTypeTitle: 'Department Office',
        responsibleRoleId: 2,
        roleCode: 'ROLE_DEPARTMENT_OFFICER',
        roleTitle: 'Department Officer',
        conditionType: 'ALWAYS',
        isMandatory: true,
        isLockedLast: false,
      },
      {
        stageId: 2,
        sequenceNo: 2,
        officeTypeId: 4,
        officeTypeCode: 'LIBRARY',
        officeTypeTitle: 'Library Office',
        responsibleRoleId: 5,
        roleCode: 'ROLE_LIBRARY_OFFICER',
        roleTitle: 'Library Officer',
        conditionType: 'ALWAYS',
        isMandatory: true,
        isLockedLast: false,
      },
      {
        stageId: 3,
        sequenceNo: 3,
        officeTypeId: 12,
        officeTypeCode: 'REGISTRAR',
        officeTypeTitle: 'Registrar Office',
        responsibleRoleId: 12,
        roleCode: 'ROLE_REGISTRAR_OFFICER',
        roleTitle: 'Registrar Officer',
        conditionType: 'ALWAYS',
        isMandatory: true,
        isLockedLast: true,
      },
    ],
  };

  const LOOKUPS = {
    officeTypes: [
      { officeTypeId: 1, typeCode: 'DEPARTMENT', defaultTitle: 'Department Office', defaultRoleId: 2, defaultRoleCode: 'ROLE_DEPARTMENT_OFFICER', defaultRoleTitle: 'Department Officer' },
      { officeTypeId: 4, typeCode: 'LIBRARY', defaultTitle: 'Library Office', defaultRoleId: 5, defaultRoleCode: 'ROLE_LIBRARY_OFFICER', defaultRoleTitle: 'Library Officer' },
      { officeTypeId: 5, typeCode: 'STUDENT_SERVICES', defaultTitle: 'Student Services', defaultRoleId: 6, defaultRoleCode: 'ROLE_STUDENT_SERVICES_OFFICER', defaultRoleTitle: 'Student Services Officer' },
      { officeTypeId: 12, typeCode: 'REGISTRAR', defaultTitle: 'Registrar Office', defaultRoleId: 12, defaultRoleCode: 'ROLE_REGISTRAR_OFFICER', defaultRoleTitle: 'Registrar Officer' },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminApi.updateWorkflowDraftStages.mockResolvedValue({ workflowId: 50, versionNo: 3, stages: [] });
    mockAdminApi.checkWorkflowDraft.mockResolvedValue({
      workflowId: 50,
      versionNo: 3,
      valid: true,
      isStale: false,
      issues: [],
      diff: { summary: { addedCount: 1, removedCount: 0, changedCount: 2, unchangedCount: 1 } },
      affectedColleges: [{ collegeId: 1, collegeCode: 'CNCS' }],
      unreadyColleges: [{ collegeId: 2, collegeCode: 'LAW', missingOffices: [{ officeTitle: 'Library Office' }] }],
      requiresUnreadyConfirmation: true,
    });
    mockAdminApi.publishWorkflowDraft.mockResolvedValue({ workflowId: 50, versionNo: 3, status: 'ACTIVE' });
  });

  it('reorders steps via accessible Up/Down buttons, adds a step before Registrar, and requires explicit confirmation for unready colleges + change note before publishing', async () => {
    const onPublished = vi.fn();
    render(
      <WorkflowDraftEditor
        draftVersion={DRAFT}
        editorLookups={LOOKUPS}
        onSaved={vi.fn()}
        onPublished={onPublished}
        onDiscarded={vi.fn()}
      />
    );

    // Move step 2 (Library) up -> becomes step 1
    fireEvent.click(screen.getByRole('button', { name: /Move step 2 up/i }));
    const items = screen.getByRole('list', { name: /Editable draft steps/i }).querySelectorAll('li');
    expect(items[0].textContent).toContain('Library Office');
    expect(items[1].textContent).toContain('Department Office');
    expect(items[2].textContent).toContain('Registrar Office');

    // Add Student Services before locked Registrar
    selectComboboxOption(screen.getByLabelText(/^Office type/i), '5');
    fireEvent.click(screen.getByRole('button', { name: /Add step before Registrar/i }));
    const updatedItems = screen.getByRole('list', { name: /Editable draft steps/i }).querySelectorAll('li');
    expect(updatedItems).toHaveLength(4);
    expect(updatedItems[2].textContent).toContain('Student Services');
    expect(updatedItems[3].textContent).toContain('Registrar Office');

    // Review & Publish -> auto-saves, runs check, opens publish modal
    fireEvent.click(screen.getByRole('button', { name: /Review & publish/i }));
    await waitFor(() => expect(mockAdminApi.updateWorkflowDraftStages).toHaveBeenCalledTimes(1));
    const dialog = await screen.findByRole('dialog');

    const publishBtn = within(dialog).getByRole('button', { name: /Publish v3/i });
    expect(publishBtn).toBeDisabled();

    // Fill change note ONLY -> still disabled because unready college confirmation checkbox is unchecked!
    fireEvent.change(within(dialog).getByLabelText(/Change note/i), {
      target: { value: 'Updated undergraduate clearance order' },
    });
    expect(publishBtn).toBeDisabled();

    // Explicitly check unready college confirmation -> Publish button enables!
    fireEvent.click(within(dialog).getByLabelText(/I explicitly confirm publishing/i));
    expect(publishBtn).not.toBeDisabled();

    fireEvent.click(publishBtn);
    await waitFor(() => {
      expect(mockAdminApi.publishWorkflowDraft).toHaveBeenCalledWith(50, {
        changeNote: 'Updated undergraduate clearance order',
        confirmUnreadyColleges: true,
      });
    });
    expect(onPublished).toHaveBeenCalledWith(3);
  });
});
