import { useState } from 'react';
import { submitPaymentEvidence } from '../../../api/endpoints/requests.js';
import {
  Button,
  Field,
  InfoBanner,
  StatusBadge,
} from '../../../design-system/components/index.js';
import { formatDateTime } from '../../shared/formatters.js';
import { statusTone } from '../../shared/statusMaps.js';

/**
 * Reusable multipart payment evidence form for Lost ID (BR-047):
 * - WOREDA_POLICE (Payment 1, cash): receiptNo, receiptDate, station, amountEntered, file
 * - ID_REPLACEMENT (Payment 2, digital): transactionId, paymentDate, amountEntered, file + copy account
 */
export function PaymentEvidenceForm({ requestId, payment, onSaved }) {
  const isPolice = payment.paymentCode === 'WOREDA_POLICE';
  const [receiptNo, setReceiptNo] = useState(payment.receiptNo || '');
  const [receiptDate, setReceiptDate] = useState(payment.receiptDate || '');
  const [station, setStation] = useState(payment.station || '');
  const [transactionId, setTransactionId] = useState(payment.transactionId || '');
  const [paymentDate, setPaymentDate] = useState(payment.paymentDate || '');
  const [amountEntered, setAmountEntered] = useState(
    payment.amountEntered !== null && payment.amountEntered !== undefined
      ? String(payment.amountEntered)
      : payment.expectedAmount !== null && payment.expectedAmount !== undefined
        ? String(payment.expectedAmount)
        : ''
  );
  const [file, setFile] = useState(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  async function handleCopyAccount() {
    if (!payment.expectedAccount) return;
    try {
      await navigator.clipboard?.writeText(payment.expectedAccount);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) {
      setError('Please select a receipt scan or photo (JPG, PNG, or PDF).');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const fields = isPolice
        ? { receiptNo, receiptDate, station, amountEntered }
        : { transactionId, paymentDate, amountEntered };
      await submitPaymentEvidence(requestId, payment.paymentCode, fields, file);
      setFile(null);
      setSuccess('Payment evidence uploaded.');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink">{payment.label}</h3>
          <p className="text-xs text-ink-muted">{payment.instructions}</p>
        </div>
        <StatusBadge
          tone={statusTone(payment.verificationStatus)}
          label={payment.verificationStatus}
        />
      </div>

      {payment.lastReturnReason && (
        <InfoBanner tone="danger" title="Returned for correction">
          {payment.lastReturnReason}
        </InfoBanner>
      )}

      {!isPolice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle p-3.5 text-sm">
          <div>
            <p className="text-xs text-ink-subtle">Configured fee &amp; bank account (DC-05)</p>
            <p className="mt-0.5 font-semibold text-ink">
              {payment.expectedAmount} ETB · {payment.expectedAccount}
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={handleCopyAccount}>
            {copied ? 'Copied' : 'Copy account'}
          </Button>
        </div>
      )}

      {error && <InfoBanner tone="danger">{error}</InfoBanner>}
      {success && <InfoBanner tone="success">{success}</InfoBanner>}

      <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
        {isPolice ? (
          <>
            <Field
              id="pay-receipt-no"
              label="Police receipt number"
              required
              value={receiptNo}
              onChange={(e) => setReceiptNo(e.target.value)}
              placeholder="e.g. 05-114-2208"
            />
            <Field
              id="pay-receipt-date"
              label="Receipt date"
              type="date"
              required
              value={receiptDate}
              onChange={(e) => setReceiptDate(e.target.value)}
            />
            <Field
              id="pay-station"
              label="Woreda / Sub-city police station"
              required
              value={station}
              onChange={(e) => setStation(e.target.value)}
              placeholder="e.g. Woreda 05, Arada"
            />
          </>
        ) : (
          <>
            <Field
              id="pay-txn-id"
              label="Transaction ID (required)"
              required
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
              placeholder="e.g. FT26341K2W8P"
            />
            <Field
              id="pay-date"
              label="Payment date"
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
          </>
        )}

        <Field
          id="pay-amount"
          label="Amount paid (ETB)"
          type="number"
          min="1"
          step="0.01"
          required
          value={amountEntered}
          onChange={(e) => setAmountEntered(e.target.value)}
        />

        <div className="sm:col-span-2">
          <label
            htmlFor={`pay-file-${payment.paymentCode}`}
            className="block text-sm font-medium text-ink"
          >
            Receipt scan or photo (JPG, PNG, or PDF) <span className="text-status-danger">*</span>
          </label>
          <input
            id={`pay-file-${payment.paymentCode}`}
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="mt-1.5 block w-full text-sm text-ink-muted file:mr-3 file:min-h-[40px] file:rounded-xl file:border file:border-border-strong file:bg-surface-subtle file:px-3.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface-hover"
          />
        </div>

        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" variant="primary" loading={saving}>
            Upload payment evidence
          </Button>
        </div>
      </form>

      {payment.files?.length > 0 && (
        <div className="border-t border-border pt-3">
          <p className="text-xs font-semibold text-ink-muted">Evidence history (FR-071)</p>
          <ul className="mt-1.5 divide-y divide-border text-xs">
            {payment.files.map((f) => (
              <li key={f.fileId} className="flex items-center justify-between gap-3 py-2">
                <span className="text-ink">
                  v{f.versionNo} · {f.originalName}{' '}
                  {!f.isCurrent && <span className="text-ink-subtle">(superseded)</span>} ·{' '}
                  <span className="text-ink-subtle">{formatDateTime(f.uploadedAt)}</span>
                </span>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 font-semibold text-brand-text hover:underline"
                >
                  Open
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
