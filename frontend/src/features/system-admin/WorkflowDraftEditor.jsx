import { useEffect, useMemo, useState } from 'react';
import {
  checkWorkflowDraft,
  discardWorkflowDraft,
  publishWorkflowDraft,
  updateWorkflowDraftStages,
} from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  Field,
  InfoBanner,
  Select,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';
import { Icons } from '../../design-system/icons.js';

function toEditableStep(s) {
  return {
    officeTypeId: Number(s.officeTypeId),
    officeTypeCode: s.officeTypeCode,
    officeTypeTitle: s.officeTypeTitle,
    defaultOfficeTitle: s.defaultOfficeTitle || s.officeTypeTitle,
    customTitle: s.customTitle ?? '',
    responsibleRoleId: Number(s.responsibleRoleId),
    roleCode: s.roleCode,
    roleTitle: s.roleTitle,
    conditionType: s.conditionType || 'ALWAYS',
    conditionField: s.conditionField ?? null,
    conditionValue: s.conditionValue ?? null,
    isMandatory: s.isMandatory !== false,
    isLockedLast: Boolean(s.isLockedLast),
  };
}

export function WorkflowDraftEditor({
  draftVersion,
  editorLookups,
  onSaved,
  onPublished,
  onDiscarded,
}) {
  const [steps, setSteps] = useState(() => (draftVersion?.stages || []).map(toEditableStep));
  const [dirty, setDirty] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);

  const [newOfficeTypeId, setNewOfficeTypeId] = useState('');
  const [newConditionKey, setNewConditionKey] = useState('ALWAYS');
  const [newCustomTitle, setNewCustomTitle] = useState('');

  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState(null);
  const [editorFeedback, setEditorFeedback] = useState(null);

  const [publishOpen, setPublishOpen] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const [checkLoading, setCheckLoading] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [confirmUnready, setConfirmUnready] = useState(false);
  const [publishError, setPublishError] = useState(null);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    setSteps((draftVersion?.stages || []).map(toEditableStep));
    setDirty(false);
    setEditorError(null);
  }, [draftVersion?.workflowId, draftVersion?.stages]);

  const officeTypes = useMemo(() => editorLookups?.officeTypes || [], [editorLookups]);
  const usedOfficeTypeIds = useMemo(
    () => new Set(steps.map((s) => Number(s.officeTypeId))),
    [steps]
  );
  const availableOfficeTypes = useMemo(
    () => officeTypes.filter((ot) => !usedOfficeTypeIds.has(Number(ot.officeTypeId))),
    [officeTypes, usedOfficeTypeIds]
  );

  const selectedNewOt = useMemo(
    () => officeTypes.find((ot) => String(ot.officeTypeId) === String(newOfficeTypeId)) || null,
    [officeTypes, newOfficeTypeId]
  );

  function moveStep(fromIdx, toIdx) {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= steps.length) return;
    if (steps[fromIdx]?.isLockedLast || steps[toIdx]?.isLockedLast) return;
    setSteps((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setDirty(true);
    setEditorFeedback(null);
  }

  function handleRemoveStep(idx) {
    if (steps[idx]?.isLockedLast) return;
    setSteps((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
    setEditorFeedback(null);
  }

  function handleConditionChange(idx, condKey) {
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        if (condKey === 'FOREIGN_ONLY') {
          return {
            ...s,
            conditionType: 'STUDENT_FLAG',
            conditionField: 'is_foreign',
            conditionValue: 'true',
          };
        }
        return {
          ...s,
          conditionType: 'ALWAYS',
          conditionField: null,
          conditionValue: null,
        };
      })
    );
    setDirty(true);
  }

  function handleAddStep(e) {
    if (e) e.preventDefault();
    if (!selectedNewOt) return;

    const isForeignCond = newConditionKey === 'FOREIGN_ONLY';
    const nextStep = {
      officeTypeId: Number(selectedNewOt.officeTypeId),
      officeTypeCode: selectedNewOt.typeCode,
      officeTypeTitle: newCustomTitle.trim() || selectedNewOt.defaultTitle,
      defaultOfficeTitle: selectedNewOt.defaultTitle,
      customTitle: newCustomTitle.trim(),
      responsibleRoleId: Number(selectedNewOt.defaultRoleId),
      roleCode: selectedNewOt.defaultRoleCode,
      roleTitle: selectedNewOt.defaultRoleTitle,
      conditionType: isForeignCond ? 'STUDENT_FLAG' : 'ALWAYS',
      conditionField: isForeignCond ? 'is_foreign' : null,
      conditionValue: isForeignCond ? 'true' : null,
      isMandatory: true,
      isLockedLast: false,
    };

    setSteps((prev) => {
      const lockedIdx = prev.findIndex((s) => s.isLockedLast);
      if (lockedIdx >= 0) {
        const copy = [...prev];
        copy.splice(lockedIdx, 0, nextStep);
        return copy;
      }
      return [...prev, nextStep];
    });
    setNewOfficeTypeId('');
    setNewConditionKey('ALWAYS');
    setNewCustomTitle('');
    setDirty(true);
    setEditorFeedback(null);
  }

  function serializeStages() {
    return steps.map((s) => ({
      officeTypeId: Number(s.officeTypeId),
      responsibleRoleId: Number(s.responsibleRoleId),
      conditionType: s.conditionType || 'ALWAYS',
      conditionField: s.conditionType === 'STUDENT_FLAG' ? s.conditionField : null,
      conditionValue: s.conditionType === 'STUDENT_FLAG' ? String(s.conditionValue) : null,
      isMandatory: s.isMandatory !== false,
      isLockedLast: Boolean(s.isLockedLast),
      customTitle: s.customTitle ? String(s.customTitle).trim() || null : null,
    }));
  }

  async function handleSaveDraft() {
    setSaving(true);
    setEditorError(null);
    setEditorFeedback(null);
    try {
      await updateWorkflowDraftStages(draftVersion.workflowId, serializeStages());
      setDirty(false);
      setEditorFeedback(`Draft v${draftVersion.versionNo} saved.`);
      if (onSaved) await onSaved();
      return true;
    } catch (err) {
      setEditorError(err?.message || 'Unable to save workflow draft.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenPublishReview() {
    setEditorError(null);
    if (dirty) {
      const ok = await handleSaveDraft();
      if (!ok) return;
    }
    setPublishOpen(true);
    setCheckLoading(true);
    setCheckResult(null);
    setPublishError(null);
    setConfirmUnready(false);
    setChangeNote('');
    try {
      const res = await checkWorkflowDraft(draftVersion.workflowId);
      setCheckResult(res);
    } catch (err) {
      setPublishError(err?.message || 'Unable to run pre-publish checks.');
    } finally {
      setCheckLoading(false);
    }
  }

  async function handleConfirmPublish() {
    if (changeNote.trim().length < 5) {
      setPublishError('Please provide a change note of at least 5 characters.');
      return;
    }
    setPublishing(true);
    setPublishError(null);
    try {
      await publishWorkflowDraft(draftVersion.workflowId, {
        changeNote: changeNote.trim(),
        confirmUnreadyColleges: confirmUnready,
      });
      setPublishOpen(false);
      if (onPublished) await onPublished(draftVersion.versionNo);
    } catch (err) {
      setPublishError(err?.message || 'Unable to publish workflow.');
    } finally {
      setPublishing(false);
    }
  }

  async function handleDiscard() {
    setSaving(true);
    setEditorError(null);
    try {
      await discardWorkflowDraft(draftVersion.workflowId);
      if (onDiscarded) await onDiscarded();
    } catch (err) {
      setEditorError(err?.message || 'Unable to discard draft.');
    } finally {
      setSaving(false);
    }
  }

  const canClickPublish =
    Boolean(checkResult?.valid) &&
    !checkResult?.isStale &&
    changeNote.trim().length >= 5 &&
    (!checkResult?.requiresUnreadyConfirmation || confirmUnready);

  return (
    <div className="space-y-4">
      <InfoBanner tone="warning" title={`Editing Draft v${draftVersion.versionNo}`}>
        Changes saved here stay in draft until you publish. Drag steps or use the Up/Down buttons to
        reorder. The Registrar Office remains locked as the final step. Already-submitted requests
        will keep their previous workflow version.
      </InfoBanner>

      {editorFeedback && <InfoBanner tone="success">{editorFeedback}</InfoBanner>}
      {editorError && <InfoBanner tone="danger">{editorError}</InfoBanner>}

      <Card
        title={`Draft v${draftVersion.versionNo} steps (${steps.length})`}
        subtitle={dirty ? 'Unsaved changes' : 'All changes saved to draft'}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={saving} onClick={handleDiscard}>
              Discard draft
            </Button>
            <Button size="sm" variant="secondary" loading={saving} onClick={handleSaveDraft}>
              Save draft
            </Button>
            <Button size="sm" variant="primary" disabled={saving} onClick={handleOpenPublishReview}>
              Review &amp; publish
            </Button>
          </div>
        }
      >
        <ol className="space-y-2.5" aria-label="Editable draft steps">
          {steps.map((step, idx) => {
            const isLocked = step.isLockedLast;
            const canMoveUp = !isLocked && idx > 0;
            const canMoveDown =
              !isLocked && idx < steps.length - 1 && !steps[idx + 1]?.isLockedLast;

            return (
              <li
                key={`${step.officeTypeId}-${idx}`}
                draggable={!isLocked}
                onDragStart={() => {
                  if (!isLocked) setDragIndex(idx);
                }}
                onDragOver={(e) => {
                  if (!isLocked && dragIndex !== null && dragIndex !== idx) {
                    e.preventDefault();
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!isLocked && dragIndex !== null && dragIndex !== idx) {
                    moveStep(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`rounded-2xl border p-3.5 transition ${
                  dragIndex === idx
                    ? 'border-brand bg-brand-soft/40'
                    : 'border-border bg-surface-subtle/30'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white"
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-ink">{step.officeTypeTitle}</span>
                        <span className="font-mono text-[11px] text-ink-muted">
                          {step.officeTypeCode}
                        </span>
                        {isLocked && <StatusBadge tone="warning" label="Locked final step" />}
                      </div>
                      <p className="text-xs text-ink-muted">
                        Permitted role: <strong className="text-ink">{step.roleTitle}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isLocked && (
                      <div className="min-w-[175px]">
                        <Select
                          aria-label={`Condition for step ${idx + 1}`}
                          size="sm"
                          value={
                            step.conditionType === 'STUDENT_FLAG' &&
                            step.conditionField === 'is_foreign'
                              ? 'FOREIGN_ONLY'
                              : 'ALWAYS'
                          }
                          onChange={(e) => handleConditionChange(idx, e.target.value)}
                          options={[
                            { value: 'ALWAYS', label: 'Always required' },
                            { value: 'FOREIGN_ONLY', label: 'Foreign students only' },
                          ]}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={!canMoveUp}
                      onClick={() => moveStep(idx, idx - 1)}
                      aria-label={`Move step ${idx + 1} up`}
                      title="Move up"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-border-strong bg-surface text-ink-muted transition hover:bg-surface-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Icons.ChevronUp aria-hidden="true" className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!canMoveDown}
                      onClick={() => moveStep(idx, idx + 1)}
                      aria-label={`Move step ${idx + 1} down`}
                      title="Move down"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-border-strong bg-surface text-ink-muted transition hover:bg-surface-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Icons.ChevronDown aria-hidden="true" className="h-4 w-4" />
                    </button>
                    {!isLocked && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove step ${idx + 1}`}
                        onClick={() => handleRemoveStep(idx)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </Card>

      <Card title="Add workflow step" subtitle="Only supported office types and their permitted approving roles can be added.">
        <form onSubmit={handleAddStep} className="grid gap-3 sm:grid-cols-3">
          <Select
            id="editor-add-office-type"
            label="Office type"
            value={newOfficeTypeId}
            onChange={(e) => setNewOfficeTypeId(e.target.value)}
            placeholder={
              availableOfficeTypes.length === 0
                ? 'All office types already added'
                : 'Select office type…'
            }
            disabled={availableOfficeTypes.length === 0}
            options={availableOfficeTypes.map((ot) => ({
              value: String(ot.officeTypeId),
              label: `${ot.defaultTitle} (${ot.defaultRoleTitle})`,
            }))}
          />
          <Select
            id="editor-add-condition"
            label="Condition"
            value={newConditionKey}
            onChange={(e) => setNewConditionKey(e.target.value)}
            options={[
              { value: 'ALWAYS', label: 'Always required' },
              { value: 'FOREIGN_ONLY', label: 'Foreign students only' },
            ]}
          />
          <Field
            id="editor-add-title"
            label="Step display title (optional)"
            value={newCustomTitle}
            onChange={(e) => setNewCustomTitle(e.target.value)}
            placeholder={selectedNewOt?.defaultTitle || 'Default office title'}
          />
          <div className="sm:col-span-3 flex justify-end">
            <Button type="submit" variant="secondary" disabled={!selectedNewOt}>
              Add step before Registrar
            </Button>
          </div>
        </form>
      </Card>

      {/* Publish Review & Confirmation Modal */}
      <Dialog
        open={publishOpen}
        title={`Publish Workflow Draft v${draftVersion.versionNo}`}
        onClose={() => setPublishOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={publishing}
              disabled={!canClickPublish}
              onClick={handleConfirmPublish}
            >
              Publish v{draftVersion.versionNo}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {checkLoading && <p className="text-sm text-ink-muted">Running pre-publish checks…</p>}
          {publishError && <InfoBanner tone="danger">{publishError}</InfoBanner>}
          {checkResult && (
            <>
              {checkResult.issues?.length > 0 && (
                <InfoBanner tone="danger" title="Cannot publish — fix these issues first">
                  <ul className="list-disc pl-4 space-y-1">
                    {checkResult.issues.map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                </InfoBanner>
              )}

              <div className="flex flex-wrap gap-2">
                <StatusBadge
                  tone="success"
                  label={`+${checkResult.diff?.summary?.addedCount ?? 0} added`}
                />
                <StatusBadge
                  tone="danger"
                  label={`-${checkResult.diff?.summary?.removedCount ?? 0} removed`}
                />
                <StatusBadge
                  tone="warning"
                  label={`${checkResult.diff?.summary?.changedCount ?? 0} modified`}
                />
                <StatusBadge
                  tone="info"
                  label={`${checkResult.affectedColleges?.length ?? 0} college(s) affected`}
                />
              </div>

              {checkResult.unreadyColleges?.length > 0 && (
                <div className="space-y-2 rounded-xl border border-status-warning-border bg-status-warning-bg/40 p-3">
                  <p className="text-xs font-bold text-ink">
                    {checkResult.unreadyColleges.length} college(s) are not ready for this workflow:
                  </p>
                  <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-ink-muted">
                    {checkResult.unreadyColleges.map((c) => (
                      <li key={c.collegeId}>
                        <strong className="text-ink">{c.collegeCode}</strong>:{' '}
                        {c.missingOffices.map((m) => m.officeTitle).join(', ')}
                      </li>
                    ))}
                  </ul>
                  <Checkbox
                    id="confirm-unready-publish"
                    label={`I explicitly confirm publishing even though ${checkResult.unreadyColleges.length} college(s) cannot submit until configured`}
                    checked={confirmUnready}
                    onChange={(e) => setConfirmUnready(e.target.checked)}
                  />
                </div>
              )}

              <Textarea
                id="publish-change-note"
                label="Change note (required)"
                required
                rows={3}
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="Explain why this workflow version is being published…"
              />
            </>
          )}
        </div>
      </Dialog>
    </div>
  );
}
