import { useState } from 'react';
import { FileUpload, Select } from '../../../design-system/components/index.js';
import {
  uploadRequestDocument,
  removeRequestDocument,
} from '../../../api/endpoints/requests.js';

export function DocumentUploader({
  requestId,
  documents = [],
  documentRequirements = [],
  allowRemove = true,
  onUpdated,
}) {
  const [error, setError] = useState(null);
  const defaultReqKey = documentRequirements[0]?.requirementKey || '';
  const [selectedKey, setSelectedKey] = useState(defaultReqKey);

  const visibleDocuments = documents.filter((d) => d.isCurrent !== false);
  const effectiveRequirementKey =
    documentRequirements.some((r) => r.requirementKey === selectedKey)
      ? selectedKey
      : selectedKey === ''
        ? null
        : defaultReqKey || null;

  async function handleSelect(file) {
    setError(null);
    try {
      await uploadRequestDocument(requestId, file, effectiveRequirementKey || null);
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemove(fileInfo) {
    if (!allowRemove) return;
    setError(null);
    try {
      await removeRequestDocument(requestId, fileInfo.fileId);
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-3">
      {documentRequirements.length > 0 && (
        <Select
          id={`doc-req-type-${requestId}`}
          label="Document type"
          value={selectedKey}
          onChange={(e) => setSelectedKey(e.target.value)}
          options={[
            ...documentRequirements.map((r) => ({
              value: r.requirementKey,
              label: r.isRequired ? `${r.label} (Required)` : r.label,
            })),
            { value: '', label: 'Additional supporting document' },
          ]}
        />
      )}
      <FileUpload
        id={`doc-upload-${requestId}`}
        label="Supporting documents (optional)"
        files={visibleDocuments}
        onSelectFile={handleSelect}
        onRemoveFile={allowRemove ? handleRemove : undefined}
        error={error}
      />
      {!allowRemove && visibleDocuments.length > 0 && (
        <p className="text-xs text-ink-subtle">
          Existing documents remain attached during revision. Upload a new file to add or replace a
          required document.
        </p>
      )}
    </div>
  );
}
