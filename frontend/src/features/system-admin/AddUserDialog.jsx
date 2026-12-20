import { useEffect, useMemo, useState } from 'react';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Dialog,
  Field,
  FormStepper,
  InfoBanner,
  Toggle,
} from '../../design-system/components/index.js';
import {
  INITIAL_ROLE_FIELDS,
  RoleFieldsSection,
  buildRolePayload,
  validateRoleFields,
} from './RoleFieldsSection.jsx';

const STEPS = ['Role', 'Details', 'Review'];

const ROLE_CARDS = [
  {
    key: 'STUDENT',
    title: 'Student',
    subtitle: 'Assigned to a college, school, department, program, and verified modality.',
    icon: 'GraduationCap',
  },
  {
    key: 'OFFICER',
    title: 'Approving Officer',
    subtitle: 'Assigned to a clearing office (college or cross-college).',
    icon: 'Shield',
  },
  {
    key: 'COLLEGE_ADMIN',
    title: 'College Administrator',
    subtitle: 'Supervises one college (max 1 active per college).',
    icon: 'Building2',
  },
  {
    key: 'SYSTEM_ADMIN',
    title: 'System Administrator',
    subtitle: 'Global platform configuration and user governance.',
    icon: 'ShieldCheck',
  },
];

const INITIAL_FORM = {
  roleGroup: 'STUDENT',
  fullName: '',
  email: '',
  phone: '',
  sendInvite: false,
  ...INITIAL_ROLE_FIELDS,
};

export function AddUserDialog({ open, onClose, lookups, onRefreshLookups, onCreate }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && typeof onRefreshLookups === 'function') {
      onRefreshLookups();
    }
  }, [open, onRefreshLookups]);

  const selectedProgram = useMemo(
    () => (lookups?.programs || []).find((p) => String(p.programId) === String(form.programId)) || null,
    [lookups?.programs, form.programId]
  );
  const selectedCollege = useMemo(
    () => (lookups?.colleges || []).find((c) => String(c.collegeId) === String(form.collegeId)) || null,
    [lookups?.colleges, form.collegeId]
  );
  const selectedSchool = useMemo(
    () => (lookups?.schools || []).find((s) => String(s.schoolUnitId) === String(form.schoolUnitId)) || null,
    [lookups?.schools, form.schoolUnitId]
  );
  const selectedOffice = useMemo(
    () => (lookups?.offices || []).find((o) => String(o.officeId) === String(form.officeId)) || null,
    [lookups?.offices, form.officeId]
  );

  function resetAndClose() {
    setStep(1);
    setForm(INITIAL_FORM);
    setErrors({});
    setSubmitError(null);
    onClose();
  }

  function validateStep2() {
    const next = {};
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      next.fullName = 'Full name is required.';
    }
    const email = form.email.trim().toLowerCase();
    if (!/^[^@\s]+@aau\.edu\.et$/.test(email)) {
      next.email = 'Must be an @aau.edu.et email address.';
    }
    Object.assign(next, validateRoleFields(form));
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    setSaving(true);
    setSubmitError(null);
    try {
      const payload = {
        roleGroup: form.roleGroup,
        fullName: form.fullName.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim() || null,
        sendInvite: form.sendInvite,
        ...buildRolePayload(form, selectedProgram),
      };

      await onCreate(payload);
      resetAndClose();
    } catch (err) {
      const map = {};
      for (const d of err.details || []) map[d.field] = d.message;
      setErrors(map);
      setSubmitError(err.message || 'Could not create user.');
      if (Object.keys(map).length > 0) setStep(2);
    } finally {
      setSaving(false);
    }
  }

  const selectedModalityLabel = form.deliveryModalityCode || form.modality;

  return (
    <Dialog
      open={open}
      title="Add user"
      onClose={resetAndClose}
      footer={
        <>
          {step > 1 ? (
            <Button variant="secondary" onClick={() => setStep((s) => s - 1)} disabled={saving}>
              Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={resetAndClose} disabled={saving}>
              Cancel
            </Button>
          )}
          {step === 1 && (
            <Button variant="primary" onClick={() => setStep(2)}>
              Next: Details
            </Button>
          )}
          {step === 2 && (
            <Button
              variant="primary"
              onClick={() => {
                if (validateStep2()) setStep(3);
              }}
            >
              Next: Review
            </Button>
          )}
          {step === 3 && (
            <Button variant="primary" loading={saving} onClick={handleSubmit}>
              Create account
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <FormStepper steps={STEPS} currentStep={step} />
        {submitError && <InfoBanner tone="danger">{submitError}</InfoBanner>}

        {step === 1 && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {ROLE_CARDS.map((rc) => {
              const Icon = Icons[rc.icon] || Icons.User;
              const selected = form.roleGroup === rc.key;
              return (
                <button
                  key={rc.key}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, roleGroup: rc.key }))}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? 'border-brand bg-brand-soft ring-2 ring-brand/25'
                      : 'border-border bg-surface-subtle hover:border-brand/40'
                  }`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-brand-text">
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-ink">{rc.title}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">{rc.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="add-user-name"
                label="Full name"
                required
                value={form.fullName}
                onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
                error={errors.fullName}
                placeholder="e.g. Selamawit Bekele"
              />
              <Field
                id="add-user-email"
                label="AAU email (@aau.edu.et)"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                error={errors.email}
                placeholder="name@aau.edu.et"
              />
            </div>

            <Field
              id="add-user-phone"
              label="Phone (optional)"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder="+251 9XX XXX XXX"
            />

            <RoleFieldsSection
              idPrefix="add-user"
              form={form}
              setForm={setForm}
              errors={errors}
              lookups={lookups}
              onNavigateAway={resetAndClose}
            />

            <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2">
              <Toggle
                id="add-user-send-invite"
                label="Send AAU Google sign-in invite email (off by default — enable only for verified real @aau.edu.et mailboxes)"
                checked={form.sendInvite}
                onChange={(v) => setForm((prev) => ({ ...prev, sendInvite: v }))}
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <p className="text-xs text-ink-muted">
              Confirm details before creating this account. Sign-in uses AAU Google OAuth.
            </p>
            <dl className="grid gap-2.5 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Role</dt>
                <dd className="font-semibold text-ink">{form.roleGroup}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Full name</dt>
                <dd className="font-semibold text-ink">{form.fullName}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">AAU Email</dt>
                <dd className="truncate font-semibold text-ink">{form.email}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Access delivery</dt>
                <dd className="font-semibold text-ink">
                  {form.sendInvite ? 'Pending invite (email sent)' : 'Active immediately'}
                </dd>
              </div>
              {form.roleGroup === 'STUDENT' && (
                <>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3">
                    <dt className="text-xs text-ink-subtle">Student ID</dt>
                    <dd className="font-mono font-semibold text-ink">{form.studentNumber}</dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3">
                    <dt className="text-xs text-ink-subtle">Unit &amp; School</dt>
                    <dd className="font-semibold text-ink">
                      {selectedCollege?.code}
                      {selectedSchool ? ` · ${selectedSchool.name}` : ''}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                    <dt className="text-xs text-ink-subtle">Program &amp; Delivery</dt>
                    <dd className="font-semibold text-ink">
                      {selectedProgram?.name} ({form.level || selectedProgram?.level} · {selectedModalityLabel})
                    </dd>
                  </div>
                </>
              )}
              {form.roleGroup === 'OFFICER' && selectedOffice && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">Office</dt>
                  <dd className="font-semibold text-ink">
                    {selectedOffice.title} ({selectedOffice.campus})
                  </dd>
                </div>
              )}
              {form.roleGroup === 'COLLEGE_ADMIN' && selectedCollege && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">Academic Unit</dt>
                  <dd className="font-semibold text-ink">
                    {selectedCollege.name} ({selectedCollege.campus})
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </div>
    </Dialog>
  );
}
