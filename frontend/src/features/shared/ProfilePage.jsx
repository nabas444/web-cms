import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getMyProfile, updateMyProfile, uploadMyPhoto } from '../../api/endpoints/me.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { getUserRoleScope } from '../../app-shell/roleScope.js';
import { Icons } from '../../design-system/icons.js';
import {
  Avatar,
  Button,
  Card,
  ErrorState,
  Field,
  InfoBanner,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  StickyFormBar,
  Tabs,
  Toast,
  Toggle,
} from '../../design-system/components/index.js';
import { PhotoEditDialog } from './PhotoEditDialog.jsx';
import { formatDateTime } from './formatters.js';

const SECTION_TABS = [
  { key: 'general', label: 'General', icon: 'User' },
  { key: 'security', label: 'Security & privacy', icon: 'ShieldCheck' },
  { key: 'notifications', label: 'Notifications', icon: 'Bell' },
];

const ROLE_NOTIFICATION_EVENTS = {
  STUDENT: [
    {
      key: 'step_approved',
      icon: 'CheckCircle2',
      title: 'Step approved',
      description: 'When an office approves your clearance stage.',
    },
    {
      key: 'request_returned',
      icon: 'RotateCcw',
      title: 'Request returned',
      description: 'When an office requests corrections before resubmission.',
    },
    {
      key: 'certificate_ready',
      icon: 'FileCheck2',
      title: 'Completion record ready',
      description: 'When the Registrar issues your QR-verified PDF.',
    },
    {
      key: 'deadline_reminders',
      icon: 'Clock',
      title: 'Deadline reminders',
      description: 'Academic calendar withdrawal and return reminders.',
    },
  ],
  OFFICER: [
    {
      key: 'new_queue',
      icon: 'Inbox',
      title: 'New request in queue',
      description: 'When a student request reaches your office stage.',
    },
    {
      key: 'resubmitted',
      icon: 'RotateCcw',
      title: 'Student resubmitted',
      description: 'When a returned request is corrected and sent back.',
    },
    {
      key: 'overdue_warning',
      icon: 'AlertTriangle',
      title: 'Overdue warning',
      description: 'Reminders for tasks past your office SLA.',
    },
  ],
  COLLEGE_ADMIN: [
    {
      key: 'overdue_alert',
      icon: 'AlertTriangle',
      title: 'Overdue task alert',
      description: 'Escalations when college offices exceed turnaround targets.',
    },
    {
      key: 'completed_record',
      icon: 'Archive',
      title: 'Completed record received',
      description: 'When a finalized Registrar PDF arrives for college filing.',
    },
  ],
  SYSTEM_ADMIN: [
    {
      key: 'platform_notices',
      icon: 'Megaphone',
      title: 'System & announcement notices',
      description: 'Published university-wide alerts and operational messages.',
    },
  ],
};

function getRoleGroup(roleCode) {
  if (roleCode === 'ROLE_STUDENT') return 'STUDENT';
  if (roleCode === 'ROLE_COLLEGE_ADMIN') return 'COLLEGE_ADMIN';
  if (roleCode === 'ROLE_SYSTEM_ADMIN') return 'SYSTEM_ADMIN';
  return 'OFFICER';
}

function parseHashTab(hash) {
  const clean = (hash || '').replace(/^#/, '').toLowerCase();
  if (SECTION_TABS.some((t) => t.key === clean)) return clean;
  return 'general';
}

function detectDeviceSummary() {
  if (typeof navigator === 'undefined') return 'Web browser';
  const ua = navigator.userAgent || '';
  const browser = ua.includes('Edg/')
    ? 'Microsoft Edge'
    : ua.includes('Chrome/')
      ? 'Google Chrome'
      : ua.includes('Firefox/')
        ? 'Mozilla Firefox'
        : ua.includes('Safari/')
          ? 'Safari'
          : 'Web browser';
  const os = ua.includes('Windows')
    ? 'Windows'
    : ua.includes('Mac OS')
      ? 'macOS'
      : ua.includes('Linux')
        ? 'Linux'
        : ua.includes('Android')
          ? 'Android'
          : ua.includes('iPhone') || ua.includes('iPad')
            ? 'iOS'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

function validatePhone(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 30) return 'Phone number must be 30 characters or fewer.';
  if (!/^[+\d\s()-]{6,30}$/.test(trimmed)) {
    return 'Enter a valid phone number (digits, +, spaces, hyphens, or parentheses).';
  }
  return null;
}

export function ProfilePage() {
  const { user, signOut, refreshSession } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState(() => parseHashTab(location.hash));
  const [profile, setProfile] = useState(null);
  const [loadError, setLoadError] = useState(null);

  // Editable persisted fields (real backend PATCH /api/v1/me/profile schema)
  const [phone, setPhone] = useState('');
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [digestMode, setDigestMode] = useState('NONE');
  const [digestTime, setDigestTime] = useState('08:00');

  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [photoDialogOpen, setPhotoDialogOpen] = useState(false);

  const roleGroup = getRoleGroup(user?.primaryRoleCode);
  const scope = getUserRoleScope(user);
  const deviceLabel = useMemo(() => detectDeviceSummary(), []);

  useEffect(() => {
    setActiveTab(parseHashTab(location.hash));
  }, [location.hash]);

  function loadProfile() {
    setLoadError(null);
    getMyProfile()
      .then((data) => {
        setProfile(data);
        setPhone(data.settings.phone || '');
        setNotifyInApp(Boolean(data.settings.notifyInApp));
        setNotifyEmail(Boolean(data.settings.notifyEmail));
        setDigestMode(data.settings.digestMode || 'NONE');
        setDigestTime(data.settings.digestTime || '08:00');
      })
      .catch((err) => setLoadError(err.message));
  }

  useEffect(() => {
    loadProfile();
  }, []);

  const isDirty = useMemo(() => {
    if (!profile) return false;
    const savedPhone = profile.settings.phone || '';
    const savedDigest = profile.settings.digestMode || 'NONE';
    const savedTime = profile.settings.digestTime || '08:00';
    return (
      phone !== savedPhone ||
      notifyInApp !== Boolean(profile.settings.notifyInApp) ||
      notifyEmail !== Boolean(profile.settings.notifyEmail) ||
      digestMode !== savedDigest ||
      (digestMode === 'DAILY' && digestTime !== savedTime)
    );
  }, [profile, phone, notifyInApp, notifyEmail, digestMode, digestTime]);

  // Warn before browser refresh / tab close when unsaved changes exist
  useEffect(() => {
    if (!isDirty) return undefined;
    function handleBeforeUnload(e) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  function handleTabChange(nextKey) {
    setActiveTab(nextKey);
    navigate({ pathname: location.pathname, hash: `#${nextKey}` }, { replace: true });
  }

  function handleDiscard() {
    if (!profile) return;
    setPhone(profile.settings.phone || '');
    setNotifyInApp(Boolean(profile.settings.notifyInApp));
    setNotifyEmail(Boolean(profile.settings.notifyEmail));
    setDigestMode(profile.settings.digestMode || 'NONE');
    setDigestTime(profile.settings.digestTime || '08:00');
    setFieldErrors({});
  }

  async function handleSave(e) {
    e.preventDefault();
    const nextErrors = {};
    const phoneErr = validatePhone(phone);
    if (phoneErr) nextErrors.phone = phoneErr;
    if (digestMode === 'DAILY' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(digestTime)) {
      nextErrors.digestTime = 'Use 24-hour HH:MM format.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setToast({ tone: 'danger', message: 'Please fix the highlighted fields.' });
      return;
    }

    setSaving(true);
    setFieldErrors({});
    try {
      const updated = await updateMyProfile({
        phone: phone.trim() || null,
        notifyInApp,
        notifyEmail,
        digestMode,
        digestTime: digestMode === 'DAILY' ? digestTime : null,
      });
      setProfile(updated);
      setPhone(updated.settings.phone || '');
      setNotifyInApp(Boolean(updated.settings.notifyInApp));
      setNotifyEmail(Boolean(updated.settings.notifyEmail));
      setDigestMode(updated.settings.digestMode || 'NONE');
      setDigestTime(updated.settings.digestTime || '08:00');
      setToast({ tone: 'success', message: 'Profile & settings saved.' });
    } catch (err) {
      const map = {};
      for (const d of err.details || []) map[d.field] = d.message;
      setFieldErrors(map);
      setToast({ tone: 'danger', message: err.message || 'Could not save settings.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleApplyPhoto(file) {
    const res = await uploadMyPhoto(file);
    setProfile((prev) => (prev ? { ...prev, photoUrl: res.photoUrl } : prev));
    await refreshSession();
    setToast({ tone: 'success', message: 'Profile photo updated.' });
  }

  // Build role-tailored read-only identity tiles from real backend fields
  const identityTiles = useMemo(() => {
    if (!profile) return [];
    const lookup = new Map((profile.lockedFields || []).map((f) => [f.key, f.value]));

    if (roleGroup === 'STUDENT') {
      return [
        { icon: 'CreditCard', label: 'Student ID', value: user?.student?.studentNumber || lookup.get('student_number') || '—' },
        { icon: 'Building2', label: 'College', value: user?.college?.name || lookup.get('college') || '—' },
        { icon: 'BookOpen', label: 'Program', value: lookup.get('program') || '—' },
        {
          icon: 'GraduationCap',
          label: 'Level & Modality',
          value: [lookup.get('level'), lookup.get('modality')].filter(Boolean).join(' · ') || '—',
        },
        ...(user?.student?.academicStatus
          ? [{ icon: 'CheckCircle2', label: 'Academic status', value: user.student.academicStatus, badge: true }]
          : []),
        ...(user?.student?.sponsorshipStatus
          ? [{ icon: 'Shield', label: 'Sponsorship', value: user.student.sponsorshipStatus }]
          : []),
      ];
    }

    if (roleGroup === 'COLLEGE_ADMIN') {
      return [
        { icon: 'CreditCard', label: 'Staff ID', value: `AAU-${profile.userId}` },
        { icon: 'Building2', label: 'College', value: user?.college?.name || lookup.get('college') || '—' },
        { icon: 'Globe', label: 'Campus', value: user?.college?.campus || 'Addis Ababa University' },
        { icon: 'ShieldCheck', label: 'Oversight scope', value: 'Supervision & filing (BR-007)' },
      ];
    }

    if (roleGroup === 'SYSTEM_ADMIN') {
      return [
        { icon: 'CreditCard', label: 'Admin ID', value: `SYS-${profile.userId}` },
        { icon: 'ShieldCheck', label: 'Access tier', value: scope.roleLabel },
        { icon: 'Globe', label: 'Managed scope', value: 'All AAU campuses' },
        { icon: 'FileCheck2', label: 'Governance', value: 'Aggregate-only (FR-017)' },
      ];
    }

    // Officer
    return [
      { icon: 'CreditCard', label: 'Staff ID', value: `AAU-${profile.userId}` },
      { icon: 'Building2', label: 'Office', value: user?.office?.title || lookup.get('office') || '—' },
      {
        icon: 'Globe',
        label: 'Scope',
        value:
          user?.office?.scopeType === 'CROSS_COLLEGE'
            ? 'Cross-college (All AAU)'
            : user?.college?.name || lookup.get('college') || 'College',
      },
      { icon: 'Shield', label: 'Approval authority', value: scope.roleLabel },
    ];
  }, [profile, roleGroup, scope.roleLabel, user]);

  const roleEvents = ROLE_NOTIFICATION_EVENTS[roleGroup] || ROLE_NOTIFICATION_EVENTS.OFFICER;
  const auditRoute =
    roleGroup === 'SYSTEM_ADMIN'
      ? '/admin/audit'
      : roleGroup === 'COLLEGE_ADMIN'
        ? '/college/audit'
        : '/office/access-log';

  if (loadError && !profile) {
    return <ErrorState message={loadError} onRetry={loadProfile} />;
  }

  if (!profile) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-64 rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-48 rounded-2xl lg:col-span-3" />
          <Skeleton className="h-72 rounded-2xl lg:col-span-9" />
        </div>
      </div>
    );
  }

  const idChip =
    roleGroup === 'STUDENT'
      ? user?.student?.studentNumber
      : roleGroup === 'SYSTEM_ADMIN'
        ? `SYS-${profile.userId}`
        : `AAU-${profile.userId}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile & settings"
        breadcrumbs={[
          { label: 'Home', to: user?.homePath || '/' },
          { label: 'Profile' },
        ]}
        subtitle="Manage your contact info, session security, and alerts."
      />

      {/* Full-width Hero Card with Subtle Token Gradient + Real Session Tiles */}
      <section
        aria-label="Account summary"
        className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card"
      >
        <div className="h-20 bg-gradient-to-r from-brand/15 via-brand-soft to-surface-subtle sm:h-24" />
        <div className="px-5 pb-5">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="-mt-10 flex flex-col gap-4 sm:flex-row sm:items-end">
              {/* Avatar with staff-only Camera button (DC-33) */}
              <div className="relative w-fit shrink-0">
                <div className="rounded-full ring-4 ring-surface">
                  <Avatar name={profile.fullName} photoUrl={profile.photoUrl} size="lg" />
                </div>
                {profile.canUploadPhoto ? (
                  <button
                    type="button"
                    onClick={() => setPhotoDialogOpen(true)}
                    aria-label="Edit profile photo"
                    title="Edit profile photo"
                    className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-border bg-brand text-white shadow-sm transition hover:bg-brand-hover focus:outline-none focus:ring-2 focus:ring-brand/40"
                  >
                    <Icons.Camera aria-hidden="true" className="h-4 w-4" />
                  </button>
                ) : (
                  <span
                    tabIndex={0}
                    title="Student photos come from the university record (DC-33)"
                    aria-label="Student photos come from the university record (DC-33)"
                    className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface-subtle text-ink-muted shadow-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
                  >
                    <Icons.Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>

              <div className="min-w-0 space-y-1.5 pb-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight text-ink">{profile.fullName}</h2>
                  <StatusBadge tone={scope.roleTone} label={scope.roleLabel} />
                  <StatusBadge tone="success" label="Verified account" />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  {idChip && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle px-2.5 py-0.5 font-mono font-semibold text-ink">
                      {idChip}
                    </span>
                  )}
                  {scope.scopeName && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle px-2.5 py-0.5 font-medium text-ink-muted">
                      <Icons.Building2 aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                      {scope.scopeName}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Two Real Session Stat Tiles */}
            <div className="grid grid-cols-2 gap-3 sm:max-w-md lg:w-auto">
              <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-ink-subtle">Last sign-in</p>
                <p className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                  {profile.lastSignInAt ? formatDateTime(profile.lastSignInAt) : 'Current session'}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-ink-subtle">Session expires</p>
                <p className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                  {user?.sessionExpiresAt ? formatDateTime(user.sessionExpiresAt) : 'Active'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Left Sub-Nav Rail (Desktop) / Scrollable Tabs (Mobile) + Content */}
      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Mobile Tabs */}
          <div className="lg:hidden">
            <Tabs
              ariaLabel="Profile sections"
              items={SECTION_TABS.map(({ key, label }) => ({ key, label }))}
              activeKey={activeTab}
              onChange={handleTabChange}
            />
          </div>

          {/* Desktop Left Sub-Navigation Rail */}
          <aside className="hidden lg:col-span-3 lg:block">
            <nav
              aria-label="Profile sections"
              className="sticky top-20 space-y-1 rounded-2xl border border-border bg-surface p-2 shadow-card"
            >
              {SECTION_TABS.map((item) => {
                const Icon = Icons[item.icon] || Icons.User;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleTabChange(item.key)}
                    className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-brand/40 ${
                      active
                        ? 'bg-brand text-white shadow-sm'
                        : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                    }`}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Active Tab Content */}
          <div className="space-y-6 lg:col-span-9">
            {activeTab === 'general' && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Card
                  title="Personal details"
                  subtitle="Contact number is editable; directory fields are locked."
                >
                  <div className="space-y-4">
                    <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink-subtle">Full name</span>
                        <span
                          title="Managed by the University directory"
                          className="inline-flex items-center gap-1 text-[11px] text-ink-subtle"
                        >
                          <Icons.Lock aria-hidden="true" className="h-3 w-3" />
                          Directory
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm font-semibold text-ink">{profile.fullName}</p>
                    </div>

                    <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink-subtle">Official email</span>
                        <span
                          tabIndex={0}
                          title="Managed by the University directory"
                          aria-label="Official email is managed by the University directory"
                          className="inline-flex items-center gap-1 text-[11px] text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand/40 rounded"
                        >
                          <Icons.Lock aria-hidden="true" className="h-3 w-3" />
                          Managed by AAU
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-sm font-semibold text-ink">{profile.email}</p>
                    </div>

                    <Field
                      id="profile-phone"
                      label="Phone number"
                      type="tel"
                      maxLength={30}
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (fieldErrors.phone) {
                          setFieldErrors((prev) => ({ ...prev, phone: null }));
                        }
                      }}
                      placeholder="+251 9XX XXX XXX"
                      help="Used by offices for urgent clearance follow-up."
                      error={fieldErrors.phone}
                    />
                  </div>
                </Card>

                <Card
                  title="Identity"
                  subtitle="Read-only record from the AAU directory."
                  action={
                    roleGroup === 'SYSTEM_ADMIN' ? (
                      <Link
                        to="/admin/settings"
                        className="text-xs font-semibold text-brand-text hover:underline"
                      >
                        Platform settings
                      </Link>
                    ) : null
                  }
                >
                  <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {identityTiles.map((tile) => {
                      const TileIcon = Icons[tile.icon] || Icons.Info;
                      return (
                        <div
                          key={tile.label}
                          className="rounded-xl border border-border bg-surface-subtle p-3"
                        >
                          <dt className="flex items-center gap-1.5 text-[11px] font-medium text-ink-subtle">
                            <TileIcon aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>{tile.label}</span>
                          </dt>
                          <dd className="mt-1">
                            {tile.badge ? (
                              <StatusBadge tone="success" label={tile.value} />
                            ) : (
                              <span className="block break-words text-xs font-semibold text-ink">
                                {tile.value}
                              </span>
                            )}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </Card>
              </div>
            )}

            {activeTab === 'security' && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {/* ONE compact Sign-in & security card (Google OAuth managed) */}
                <Card
                  title="Sign-in & security"
                  subtitle="Password and 2-Step Verification are managed by AAU Google."
                  action={<StatusBadge tone="info" label="AAU Google Account" />}
                >
                  <div className="space-y-4">
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-subtle p-3.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
                        <Icons.ShieldCheck aria-hidden="true" className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">Managed by AAU Google</p>
                        <p className="truncate text-xs text-ink-muted">{profile.email}</p>
                      </div>
                    </div>

                    <a
                      href="https://myaccount.google.com/security"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
                    >
                      <span>Manage Google security</span>
                      <Icons.ExternalLink aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                    </a>
                  </div>
                </Card>

                {/* Active session (real This device only) */}
                <Card
                  title="Active session"
                  subtitle="Your current authenticated browser session."
                  action={<StatusBadge tone="success" label="This device" />}
                >
                  <div className="space-y-4">
                    <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-subtle p-3.5">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
                        <Icons.Monitor aria-hidden="true" className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-semibold text-ink">{deviceLabel}</p>
                        <p className="text-xs text-ink-muted tabular-nums">
                          Last sign-in:{' '}
                          {profile.lastSignInAt ? formatDateTime(profile.lastSignInAt) : 'Active now'}
                        </p>
                        {user?.sessionExpiresAt && (
                          <p className="text-xs text-ink-subtle tabular-nums">
                            Expires: {formatDateTime(user.sessionExpiresAt)}
                          </p>
                        )}
                      </div>
                    </div>

                    <Button type="button" variant="danger-outline" size="sm" onClick={signOut}>
                      Sign out of this device
                    </Button>
                  </div>
                </Card>

                {/* Privacy card (Role-tailored) */}
                <div className="md:col-span-2">
                  <Card title="Privacy">
                    {roleGroup === 'STUDENT' ? (
                      <InfoBanner
                        tone="info"
                        title="Public QR verification (BR-063)"
                        details="Official AAU completion PDFs carry a unique QR code so employers, registrars, and offices can confirm authenticity without logging in. Only reference number, student name, completion date, and office approval names are shown."
                      >
                        QR verification is always active on official completion records.
                      </InfoBanner>
                    ) : (
                      <InfoBanner
                        tone="info"
                        title="Audit trail active (FR-113)"
                        details="All clearance decisions, administrative actions, and sensitive record views (such as student photos or police receipts) are recorded in an append-only university audit log."
                        actions={
                          <Link
                            to={auditRoute}
                            className="inline-flex min-h-[32px] items-center rounded-xl border border-border-strong bg-surface px-3 py-1 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
                          >
                            View audit log
                          </Link>
                        }
                      >
                        Decisions and sensitive record views are logged automatically.
                      </InfoBanner>
                    )}
                  </Card>
                </div>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="space-y-5">
                {/* Real delivery channel toggles + Daily digest */}
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <Card
                    title="Delivery channels"
                    subtitle="Turn channels on or off across all clearance alerts."
                    action={
                      <button
                        type="button"
                        onClick={() => {
                          const mute = notifyInApp || notifyEmail;
                          setNotifyInApp(!mute);
                          setNotifyEmail(!mute);
                        }}
                        className="text-xs font-semibold text-brand-text hover:underline"
                      >
                        {notifyInApp || notifyEmail ? 'Mute all' : 'Enable all'}
                      </button>
                    }
                  >
                    <div className="divide-y divide-border">
                      <div className="py-2 first:pt-0">
                        <Toggle
                          id="notify-in-app-toggle"
                          label="In-app notifications"
                          checked={notifyInApp}
                          onChange={setNotifyInApp}
                        />
                      </div>
                      <div className="py-2 last:pb-0">
                        <Toggle
                          id="notify-email-toggle"
                          label="University email (@aau.edu.et)"
                          checked={notifyEmail}
                          onChange={setNotifyEmail}
                        />
                      </div>
                    </div>
                  </Card>

                  <Card
                    title="Daily digest"
                    subtitle="Optional daily email summary at your chosen time."
                  >
                    <div className="space-y-3">
                      <Select
                        id="digest-mode-select"
                        label="Digest frequency"
                        value={digestMode}
                        onChange={(e) => setDigestMode(e.target.value)}
                        options={[
                          { value: 'NONE', label: 'Off (immediate alerts only)' },
                          { value: 'DAILY', label: 'Daily summary' },
                        ]}
                      />
                      {digestMode === 'DAILY' && (
                        <Field
                          id="digest-time-input"
                          label="Delivery time (24h)"
                          type="time"
                          value={digestTime}
                          onChange={(e) => setDigestTime(e.target.value)}
                          error={fieldErrors.digestTime}
                        />
                      )}
                    </div>
                  </Card>
                </div>

                {/* Real-events matrix (In-app & Email columns only, zero disabled rows) */}
                <Card
                  title="Alerts for your role"
                  subtitle="Events delivered via your enabled In-app and Email channels."
                >
                  {/* Desktop matrix */}
                  <div className="hidden sm:block">
                    <div className="grid grid-cols-12 items-center border-b border-border pb-2.5 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                      <span className="col-span-8">Event</span>
                      <span className="col-span-2 text-center">In-app</span>
                      <span className="col-span-2 text-center">Email</span>
                    </div>
                    <ul className="divide-y divide-border">
                      {roleEvents.map((ev) => {
                        const EvIcon = Icons[ev.icon] || Icons.Bell;
                        return (
                          <li
                            key={ev.key}
                            className="grid grid-cols-12 items-center gap-2 py-3"
                          >
                            <div className="col-span-8 flex items-start gap-3">
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
                                <EvIcon aria-hidden="true" className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-ink">{ev.title}</p>
                                <p className="text-xs text-ink-muted">{ev.description}</p>
                              </div>
                            </div>
                            <div className="col-span-2 flex justify-center">
                              <Toggle
                                id={`ev-${ev.key}-inapp`}
                                label=""
                                checked={notifyInApp}
                                onChange={setNotifyInApp}
                              />
                            </div>
                            <div className="col-span-2 flex justify-center">
                              <Toggle
                                id={`ev-${ev.key}-email`}
                                label=""
                                checked={notifyEmail}
                                onChange={setNotifyEmail}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {/* Mobile cards */}
                  <ul className="space-y-3 sm:hidden">
                    {roleEvents.map((ev) => {
                      const EvIcon = Icons[ev.icon] || Icons.Bell;
                      return (
                        <li
                          key={ev.key}
                          className="rounded-xl border border-border bg-surface-subtle p-3.5"
                        >
                          <div className="flex items-start gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-text">
                              <EvIcon aria-hidden="true" className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-ink">{ev.title}</p>
                              <p className="text-xs text-ink-muted">{ev.description}</p>
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-4 border-t border-border pt-2.5">
                            <Toggle
                              id={`ev-m-${ev.key}-inapp`}
                              label="In-app"
                              checked={notifyInApp}
                              onChange={setNotifyInApp}
                            />
                            <Toggle
                              id={`ev-m-${ev.key}-email`}
                              label="Email"
                              checked={notifyEmail}
                              onChange={setNotifyEmail}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              </div>
            )}
          </div>
        </div>

        <StickyFormBar
          dirty={isDirty}
          saving={saving}
          saveLabel="Save changes"
          onCancel={handleDiscard}
          cancelLabel="Discard"
        />
      </form>

      {profile.canUploadPhoto && (
        <PhotoEditDialog
          open={photoDialogOpen}
          onClose={() => setPhotoDialogOpen(false)}
          onApply={handleApplyPhoto}
        />
      )}

      <Toast
        message={toast?.message}
        tone={toast?.tone || 'info'}
        onClose={() => setToast(null)}
      />
    </div>
  );
}
