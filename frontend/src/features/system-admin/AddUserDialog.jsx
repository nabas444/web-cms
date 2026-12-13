import { useMemo, useState } from 'react';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Dialog,
  Field,
  FormStepper,
  InfoBanner,
  Select,
  Toggle,
} from '../../design-system/components/index.js';

const STEPS = ['Role', 'Details', 'Review'];

const ROLE_CARDS = [
  {
    key: 'STUDENT',
    title: 'Student',
    subtitle: 'Assigned to a college, department, and program.',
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
    subtitle: 'Supervises one college (max 1 active per college, FR-010).',
    icon: 'Building2',
  },
  {
    key: 'SYSTEM_ADMIN',
    title: 'System Administrator',
    subtitle: 'Global platform configuration and user governance (FR-017).',
    icon: 'ShieldCheck',
  },
];

const INITIAL_FORM = {
  roleGroup: 'STUDENT',
  fullName: '',
  email: '',
  phone: '',
  sendInvite: true,
  studentNumber: '',
  collegeId: '',
  departmentId: '',
  programId: '',
  level: 'UNDERGRADUATE',
  modality: 'REGULAR',
  yearClass: '1',
  sponsorshipStatus: 'GOVERNMENT_SPONSORED',
  officeId: '',
};

export function AddUserDialog({ open, onClose, lookups, onCreate }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [saving, setSaving] = useState(false);

  const collegeDepartments = useMemo(
    () => (lookups.departments || []).filter((d) => String(d.collegeId) === String(form.collegeId)),
    [lookups.departments, form.collegeId]
  );

  const collegePrograms = useMemo(
    () => (lookups.programs || []).filter((p) => String(p.collegeId) === String(form.collegeId)),
    [lookups.programs, form.collegeId]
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
    if (form.roleGroup === 'STUDENT') {
      if (!form.studentNumber.trim()) next.studentNumber = 'Student ID is required.';
      if (!form.collegeId) next.collegeId = 'College is required.';
      if (!form.programId) next.programId = 'Program is required.';
    } else if (form.roleGroup === 'OFFICER') {
      if (!form.officeId) next.officeId = 'Clearing office is required.';
    } else if (form.roleGroup === 'COLLEGE_ADMIN') {
      if (!form.collegeId) next.collegeId = 'College is required.';
    }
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
      };
      if (form.roleGroup === 'STUDENT') {
        payload.studentNumber = form.studentNumber.trim();
        payload.collegeId = Number(form.collegeId);
        payload.departmentId = form.departmentId ? Number(form.departmentId) : null;
        payload.programId = Number(form.programId);
        payload.level = form.level;
        payload.modality = form.modality;
        payload.yearClass = form.yearClass ? Number(form.yearClass) : null;
        payload.sponsorshipStatus = form.sponsorshipStatus;
      } else if (form.roleGroup === 'OFFICER') {
        payload.officeId = Number(form.officeId);
      } else if (form.roleGroup === 'COLLEGE_ADMIN') {
        payload.collegeId = Number(form.collegeId);
      }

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

  const selectedCollege = (lookups.colleges || []).find((c) => String(c.collegeId) === String(form.collegeId));
  const selectedProgram = (lookups.programs || []).find((p) => String(p.programId) === String(form.programId));
  const selectedOffice = (lookups.offices || []).find((o) => String(o.officeId) === String(form.officeId));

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
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-brand-text border border-border">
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
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                error={errors.fullName}
                placeholder="e.g. Selamawit Bekele"
              />
              <Field
                id="add-user-email"
                label="AAU email (@aau.edu.et)"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                error={errors.email}
                placeholder="name@aau.edu.et"
              />
            </div>

            <Field
              id="add-user-phone"
              label="Phone (optional)"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+251 9XX XXX XXX"
            />

            {form.roleGroup === 'STUDENT' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  id="add-user-student-id"
                  label="Student ID"
                  required
                  value={form.studentNumber}
                  onChange={(e) => setForm({ ...form, studentNumber: e.target.value })}
                  error={errors.studentNumber}
                  placeholder="e.g. UGR/9001/16"
                />
                <Select
                  id="add-user-college"
                  label="College"
                  required
                  value={form.collegeId}
                  onChange={(e) =>
                    setForm({ ...form, collegeId: e.target.value, departmentId: '', programId: '' })
                  }
                  error={errors.collegeId}
                  options={[
                    { value: '', label: 'Select college…' },
                    ...(lookups.colleges || []).map((c) => ({
                      value: String(c.collegeId),
                      label: `${c.code} — ${c.name}`,
                    })),
                  ]}
                />
                <Select
                  id="add-user-dept"
                  label="Department (optional)"
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                  options={[
                    { value: '', label: 'Auto from program' },
                    ...collegeDepartments.map((d) => ({
                      value: String(d.departmentId),
                      label: d.name,
                    })),
                  ]}
                />
                <Select
                  id="add-user-program"
                  label="Program"
                  required
                  value={form.programId}
                  onChange={(e) => {
                    const prog = collegePrograms.find((p) => String(p.programId) === e.target.value);
                    setForm({
                      ...form,
                      programId: e.target.value,
                      level: prog?.level || form.level,
                      modality: prog?.modality || form.modality,
                    });
                  }}
                  error={errors.programId}
                  options={[
                    { value: '', label: 'Select program…' },
                    ...collegePrograms.map((p) => ({
                      value: String(p.programId),
                      label: `${p.name} (${p.level} · ${p.modality})`,
                    })),
                  ]}
                />
                <Select
                  id="add-user-sponsorship"
                  label="Sponsorship (FR-053)"
                  value={form.sponsorshipStatus}
                  onChange={(e) => setForm({ ...form, sponsorshipStatus: e.target.value })}
                  options={[
                    { value: 'GOVERNMENT_SPONSORED', label: 'Government-sponsored' },
                    { value: 'SELF_SPONSORED', label: 'Self-sponsored' },
                    { value: 'FOREIGN', label: 'Foreign' },
                  ]}
                />
                <Field
                  id="add-user-year"
                  label="Year of study"
                  type="number"
                  min="1"
                  max="8"
                  value={form.yearClass}
                  onChange={(e) => setForm({ ...form, yearClass: e.target.value })}
                />
              </div>
            )}

            {form.roleGroup === 'OFFICER' && (
              <Select
                id="add-user-office"
                label="Clearing office"
                required
                value={form.officeId}
                onChange={(e) => setForm({ ...form, officeId: e.target.value })}
                error={errors.officeId}
                options={[
                  { value: '', label: 'Select active office…' },
                  ...(lookups.offices || []).map((o) => ({
                    value: String(o.officeId),
                    label: o.collegeCode ? `${o.collegeCode} · ${o.title}` : `${o.title} (Cross-college)`,
                  })),
                ]}
              />
            )}

            {form.roleGroup === 'COLLEGE_ADMIN' && (
              <Select
                id="add-user-ca-college"
                label="College to administer"
                required
                value={form.collegeId}
                onChange={(e) => setForm({ ...form, collegeId: e.target.value })}
                error={errors.collegeId}
                options={[
                  { value: '', label: 'Select college…' },
                  ...(lookups.colleges || []).map((c) => ({
                    value: String(c.collegeId),
                    label: `${c.code} — ${c.name} (${c.campus})`,
                  })),
                ]}
              />
            )}

            <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2">
              <Toggle
                id="add-user-send-invite"
                label="Send AAU Google sign-in invite email (no password)"
                checked={form.sendInvite}
                onChange={(v) => setForm({ ...form, sendInvite: v })}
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
                    <dt className="text-xs text-ink-subtle">College · Program</dt>
                    <dd className="font-semibold text-ink">
                      {selectedCollege?.code} · {selectedProgram?.name}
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
                  <dt className="text-xs text-ink-subtle">College</dt>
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
