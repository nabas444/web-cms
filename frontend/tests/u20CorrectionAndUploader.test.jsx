// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockGetMyRequest = vi.fn();
const mockGetMyPayments = vi.fn();
const mockUploadRequestDocument = vi.fn();

vi.mock('../src/api/endpoints/requests.js', () => ({
  getMyRequest: (...a) => mockGetMyRequest(...a),
  getMyPayments: (...a) => mockGetMyPayments(...a),
  resubmitRequest: vi.fn(),
  uploadRequestDocument: (...a) => mockUploadRequestDocument(...a),
  removeRequestDocument: vi.fn(),
  uploadPaymentEvidence: vi.fn(),
}));

import { CorrectResubmitPage } from '../src/features/student/CorrectResubmitPage.jsx';
import { DocumentUploader } from '../src/features/student/components/DocumentUploader.jsx';

describe('U20 — Correction screen redoes returned police receipt & DocumentUploader fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows inline PaymentEvidenceForm for a RETURNED WOREDA_POLICE payment and hides document remove buttons on RETURNED requests', async () => {
    mockGetMyRequest.mockResolvedValue({
      requestId: 55,
      referenceNo: '2026-LI-000055',
      typeCode: 'LOST_ID',
      formName: 'Lost Student ID Clearance',
      status: 'RETURNED',
      fieldData: {},
      fields: [],
      documentRequirements: [],
      documents: [
        { fileId: 9, originalName: 'old-doc.pdf', isCurrent: true },
      ],
      returnInfo: {
        officeTitle: 'Campus Police Office',
        reason: 'Police receipt scan is blurry. Please upload a clear scan.',
        correctItems: [],
      },
    });
    mockGetMyPayments.mockResolvedValue([
      {
        paymentCode: 'WOREDA_POLICE',
        label: 'Woreda Police Receipt',
        verificationStatus: 'RETURNED',
        receiptNo: 'POL-123',
        notes: 'Blurry scan',
      },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/student/requests/55/correct']}>
          <Routes>
            <Route path="/student/requests/:requestId/correct" element={<CorrectResubmitPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText(/Update Woreda \/ Sub-city Police Receipt/i)).toBeTruthy();
    expect(screen.getByText('old-doc.pdf')).toBeTruthy();
    // Remove button MUST NOT be shown on a RETURNED request (backend forbids delete outside DRAFT)
    expect(screen.queryByRole('button', { name: /Remove old-doc\.pdf/i })).toBeNull();
  });

  it('DocumentUploader sends configured requirementKey (not hardcoded last_class_proof) and null when none configured', async () => {
    mockUploadRequestDocument.mockResolvedValue({ fileId: 100 });
    const file = new File(['%PDF-1.4'], 'thesis.pdf', { type: 'application/pdf' });

    const { rerender } = render(
      <DocumentUploader
        requestId={55}
        documents={[]}
        documentRequirements={[
          { requirementId: 1, requirementKey: 'thesis_submission', label: 'Thesis submission receipt', isRequired: true },
        ]}
        allowRemove
      />
    );

    const input1 = document.getElementById('doc-upload-55');
    fireEvent.change(input1, { target: { files: [file] } });
    await waitFor(() => {
      expect(mockUploadRequestDocument).toHaveBeenCalledWith(55, file, 'thesis_submission');
    });

    mockUploadRequestDocument.mockClear();
    rerender(
      <DocumentUploader
        requestId={56}
        documents={[]}
        documentRequirements={[]}
        allowRemove
      />
    );

    const input2 = document.getElementById('doc-upload-56');
    fireEvent.change(input2, { target: { files: [file] } });
    await waitFor(() => {
      expect(mockUploadRequestDocument).toHaveBeenCalledWith(56, file, null);
    });
  });
});
