import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ExternalLink,
  Globe,
  Megaphone,
  User,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.jsx';
import { DevLoginPicker } from './DevLoginPicker.jsx';
import { useGoogleIdentity } from './useGoogleIdentity.js';
import { Dialog } from '../design-system/components/Dialog.jsx';
import { listDevUsers, signInWithGoogle } from '../api/endpoints/auth.js';

function GoogleMark({ className = 'h-[22px] w-[22px]' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`${className} shrink-0`}>
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.57-5.15 3.57-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3a7.21 7.21 0 0 1-10.72-3.79H1.34v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.34 14.31A7.2 7.2 0 0 1 4.96 12c0-.8.14-1.58.38-2.31V6.6H1.34A12 12 0 0 0 0 12c0 1.94.46 3.77 1.34 5.4l4-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.34 6.6l4 3.09A7.16 7.16 0 0 1 12 4.75z"
      />
    </svg>
  );
}

const HERO_SLIDES = [
  {
    src: '/hero/aau-students-walkway.jpg',
    alt: 'Addis Ababa University students carrying backpacks along the Kennedy Library walkway',
    label: 'AAU Students · Main Walkway',
  },
  {
    src: '/hero/aau-kennedy-library.jpg',
    alt: 'Addis Ababa University Kennedy Library and 6 Kilo campus grounds',
    label: 'Kennedy Library · 6 Kilo Campus',
  },
  {
    src: '/hero/aau-campus-group.jpg',
    alt: 'Addis Ababa University students carrying bags together across campus',
    label: 'Campus Life · 6 Kilo',
  },
];

const CLEARANCE_CARDS = [
  { label: 'Undergraduate' },
  { label: 'Evening' },
  { label: 'Graduate' },
  { label: 'Lost Student ID' },
];

const FEATURE_STEPS = [
  {
    number: '01',
    id: 'clearances',
    title: 'Multi Clearance Types',
    description: 'Undergraduate, Evening, Graduate and Lost Student ID.',
    action: 'signin',
  },
  {
    number: '02',
    title: 'Fill Part I Once',
    description: 'Complete the form one time only.',
    action: 'signin',
  },
  {
    number: '03',
    title: 'Offices Review Online',
    description: 'Track your application in real time.',
    action: 'signin',
  },
  {
    number: '04',
    title: 'Track Every Step',
    description: 'Know the status of your clearance at any time.',
    action: 'signin',
  },
  {
    number: '05',
    title: 'QR Verification',
    description: 'Secure and fast document verification.',
    action: 'verify',
  },
  {
    number: '06',
    title: 'Multilingual Support',
    description: 'Use the system in English, Amharic and Afaan Oromoo.',
    action: 'language',
  },
];

const LANGUAGES = [
  { code: 'en', short: 'EN', full: 'English' },
  { code: 'am', short: 'አማ', full: 'አማርኛ' },
  { code: 'om', short: 'OM', full: 'Afaan Oromoo' },
];

const OFFICE_NUMBERS = [
  { office: 'Main Registrar Office', phone: '+251-111-239706' },
  { office: 'University Registrar (Direct)', phone: '+251-118-278433' },
];

export function SignInPage() {
  const { signInSuccess } = useAuth();
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [devUsers, setDevUsers] = useState(null);
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [activeSlide, setActiveSlide] = useState(0);
  const [langOpen, setLangOpen] = useState(false);
  const [activeNav, setActiveNav] = useState('clearances');
  const langMenuRef = useRef(null);
  const googleBtnRef = useRef(null);
  const activeLang = (i18n.language || 'en').slice(0, 2);
  const activeLangObj = LANGUAGES.find((l) => l.code === activeLang) || LANGUAGES[0];

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!langOpen) return undefined;
    function handleOutsideClick(e) {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target)) {
        setLangOpen(false);
      }
    }
    function handleEscape(e) {
      if (e.key === 'Escape') setLangOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [langOpen]);

  useEffect(() => {
    let mounted = true;
    listDevUsers()
      .then((list) => {
        if (mounted && Array.isArray(list) && list.length > 0) {
          setDevUsers(list);
        }
      })
      .catch(() => {
        if (mounted) setDevUsers(null);
      });
    return () => {
      mounted = false;
    };
  }, []);

  function finishSignIn(sessionUser) {
    setSignInOpen(false);
    signInSuccess(sessionUser);
    const next = params.get('next');
    navigate(next && next.startsWith('/') ? next : sessionUser.homePath, { replace: true });
  }

  async function handleGoogleCredential(idToken) {
    setBusy(true);
    setError(null);
    try {
      const sessionUser = await signInWithGoogle(idToken);
      finishSignIn(sessionUser);
    } catch (err) {
      if (err.code === 'NO_ROLE') {
        navigate('/access-denied?reason=NO_ROLE', { replace: true });
        return;
      }
      setError(err.message);
      setSignInOpen(true);
    } finally {
      setBusy(false);
    }
  }

  const { clientIdConfigured, gisStatus, gisError } = useGoogleIdentity({
    active: signInOpen,
    containerRef: googleBtnRef,
    onCredential: handleGoogleCredential,
    onError: (msg) => setError(msg),
  });

  function handlePrimarySignInClick() {
    if (window.__AAU_GOOGLE_ID_TOKEN__) {
      handleGoogleCredential(window.__AAU_GOOGLE_ID_TOKEN__);
      return;
    }
    setError(null);
    setSignInOpen(true);
  }

  function handleLanguageSelect(code) {
    i18n.changeLanguage(code);
    setLangOpen(false);
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Deep royal-navy announcement bar */}
      {showAnnouncement && (
        <div className="bg-[#10479A] text-white">
          <div className="relative mx-auto flex max-w-[1280px] items-center justify-center py-2.5 pl-4 pr-11 text-center text-[12px] font-medium sm:px-12 sm:text-[13px]">
            <p className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-white/95">
              <Megaphone aria-hidden="true" className="h-4 w-4 shrink-0 text-white/90" />
              <span>Addis Ababa University — Official online student clearance.</span>
              <Link
                to="/verify"
                className="inline-flex items-center gap-1 font-semibold text-white underline underline-offset-4 transition-colors hover:text-blue-200"
              >
                <span>Verify a document</span>
                <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </p>
            <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-3 sm:right-6">
              <span aria-hidden="true" className="hidden h-4 w-px bg-white/25 sm:inline-block" />
              <button
                type="button"
                onClick={() => setShowAnnouncement(false)}
                aria-label="Dismiss announcement"
                className="rounded-md p-1 text-white/80 transition hover:bg-white/15 hover:text-white"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-viewport Sliding Photo Hero + Floating White Navbar */}
      <div
        className={`relative flex flex-col bg-[#12397A] ${
          showAnnouncement ? 'min-h-[calc(100vh-42px)]' : 'min-h-screen'
        }`}
      >
        {/* Sliding AAU campus & students background carousel */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="flex h-full w-full transition-transform duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: `translateX(-${activeSlide * 100}%)` }}
          >
            {HERO_SLIDES.map((slide, idx) => (
              <div key={slide.src} className="relative h-full w-full shrink-0 overflow-hidden">
                <img
                  src={slide.src}
                  alt={slide.alt}
                  className={`h-full w-full object-cover object-center transition-transform duration-[6000ms] ease-out ${
                    activeSlide === idx ? 'scale-105' : 'scale-100'
                  }`}
                />
              </div>
            ))}
          </div>
          <div className="hero-photo-scrim absolute inset-0" />
        </div>

        {/* Borderless Transparent Header over Hero */}
        <header className="relative z-40 mx-auto w-full max-w-[1280px] px-3.5 pt-4 sm:px-8 sm:pt-6">
          <div className="flex items-center justify-between gap-2 py-2 sm:gap-6">
            {/* Left Brand Lockup with Seal + Translucent Divider */}
            <Link to="/signin" className="flex min-w-0 items-center gap-2.5 focus:outline-none sm:shrink-0 sm:gap-4">
              <img
                src="/aau-logo.jpg"
                alt="Addis Ababa University seal"
                className="h-9 w-9 shrink-0 rounded-full object-cover shadow-md sm:h-12 sm:w-12"
              />
              <span aria-hidden="true" className="hidden h-9 w-px bg-white/30 sm:block" />
              <div className="min-w-0 leading-tight">
                <p className="text-[13px] font-bold leading-[1.15] tracking-[-0.015em] text-white sm:text-[17.5px] sm:leading-tight">
                  Addis Ababa University
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-white/90 sm:text-[13px]">
                  አዲስ አበባ ዩኒቨርሲቲ
                </p>
              </div>
            </Link>

            {/* Center Navigation Links */}
            <nav
              aria-label="Landing navigation"
              className="hidden items-center gap-8 lg:flex xl:gap-10"
            >
              <a
                href="#clearances"
                onClick={() => setActiveNav('clearances')}
                className={`whitespace-nowrap border-b-2 py-2 text-[15px] transition-colors ${
                  activeNav === 'clearances'
                    ? 'border-[#60A5FA] font-semibold text-white'
                    : 'border-transparent font-medium text-white/90 hover:border-white/40 hover:text-white'
                }`}
              >
                Clearances
              </a>
              <a
                href="#why-this-system"
                onClick={() => setActiveNav('how')}
                className={`whitespace-nowrap border-b-2 py-2 text-[15px] transition-colors ${
                  activeNav === 'how'
                    ? 'border-[#60A5FA] font-semibold text-white'
                    : 'border-transparent font-medium text-white/90 hover:border-white/40 hover:text-white'
                }`}
              >
                How it works
              </a>
              <Link
                to="/verify"
                onClick={() => setActiveNav('verify')}
                className={`whitespace-nowrap border-b-2 py-2 text-[15px] transition-colors ${
                  activeNav === 'verify'
                    ? 'border-[#60A5FA] font-semibold text-white'
                    : 'border-transparent font-medium text-white/90 hover:border-white/40 hover:text-white'
                }`}
              >
                Verify
              </Link>
              <Link
                to="/help"
                onClick={() => setActiveNav('help')}
                className={`whitespace-nowrap border-b-2 py-2 text-[15px] transition-colors ${
                  activeNav === 'help'
                    ? 'border-[#60A5FA] font-semibold text-white'
                    : 'border-transparent font-medium text-white/90 hover:border-white/40 hover:text-white'
                }`}
              >
                Help
              </Link>
            </nav>

            {/* Right Controls: Transparent Language Dropdown + Divider + Sign In Pill */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-4">
              {/* Borderless Globe Language Dropdown (auto hover + click) */}
              <div
                ref={langMenuRef}
                className="relative"
                onMouseEnter={() => setLangOpen(true)}
                onMouseLeave={() => setLangOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setLangOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={langOpen}
                  aria-label="Select language"
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-full px-2 py-1.5 text-[13px] font-medium text-white transition hover:bg-white/10 sm:min-h-[42px] sm:gap-2 sm:px-3 sm:py-2 sm:text-[14.5px]"
                >
                  <Globe aria-hidden="true" className="h-4 w-4 text-white sm:h-[18px] sm:w-[18px]" />
                  <span className="hidden sm:inline">{activeLangObj.full}</span>
                  <span className="sm:hidden">{activeLangObj.short}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 text-white/90 transition-transform duration-200 sm:h-4 sm:w-4 ${
                      langOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {langOpen && (
                  <div className="absolute right-0 top-full z-50 w-40 pt-1.5">
                    <div
                      role="menu"
                      aria-label="Available languages"
                      className="rounded-2xl bg-transparent p-1 backdrop-blur-sm"
                    >
                      {LANGUAGES.map((lang) => {
                        const selected = activeLang === lang.code;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            onClick={() => handleLanguageSelect(lang.code)}
                            className={`flex w-full items-center gap-2 rounded-xl bg-transparent px-2.5 py-1.5 text-left text-[13.5px] transition-colors ${
                              selected
                                ? 'bg-white/15 font-semibold text-white'
                                : 'font-medium text-white/90 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                                selected ? 'bg-white text-[#10479A]' : 'bg-transparent'
                              }`}
                            >
                              {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                            </span>
                            <span>{lang.full}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <span aria-hidden="true" className="hidden h-5 w-px bg-white/30 sm:block" />

              <button
                type="button"
                onClick={handlePrimarySignInClick}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium text-white transition hover:bg-white/10 sm:min-h-[42px] sm:gap-2 sm:px-3.5 sm:py-2 sm:text-[14.5px]"
              >
                <User aria-hidden="true" className="h-4 w-4 text-white sm:h-[17px] sm:w-[17px]" />
                <span>Sign in</span>
              </button>
            </div>
          </div>
        </header>

        {/* Vertically Centered Full-Screen Editorial Hero */}
        <section className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 pt-12 pb-16 text-center sm:px-8 sm:pt-24 sm:pb-24">
          <h1 className="font-editorial text-[36px] font-medium leading-[1.08] tracking-[-0.02em] text-white [text-shadow:0_6px_32px_rgba(14,42,108,0.18)] sm:text-6xl sm:leading-[1.06] lg:text-[78px]">
            Clear Your University
            <br />
            Obligations Online
          </h1>

          <div className="mt-8 flex w-full max-w-[350px] flex-col items-center sm:mt-10">
            <button
              type="button"
              disabled={busy}
              onClick={handlePrimarySignInClick}
              className="group inline-flex min-h-[54px] w-full items-center justify-between gap-3 rounded-full border border-white/95 bg-white px-4 py-3 text-[14px] tracking-[-0.01em] text-[#0D2554] shadow-[0_18px_42px_-8px_rgba(10,32,92,0.36)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_22px_48px_-8px_rgba(10,32,92,0.44)] disabled:opacity-60 sm:min-h-[58px] sm:gap-4 sm:px-7 sm:text-[15px]"
            >
              <span className="flex min-w-0 items-center gap-3 sm:gap-4">
                <GoogleMark className="h-5 w-5 sm:h-6 sm:w-6" />
                <span aria-hidden="true" className="h-5 w-px shrink-0 bg-slate-200 sm:h-6" />
                <span className="truncate text-left">
                  {busy ? (
                    <span className="font-semibold">Signing in…</span>
                  ) : (
                    <>
                      <span className="font-medium">Sign in with </span>
                      <span className="font-bold">AAU Gmail</span>
                    </>
                  )}
                </span>
              </span>
              <ArrowRight
                aria-hidden="true"
                className="h-[18px] w-[18px] shrink-0 text-[#1848B8] transition-transform duration-200 group-hover:translate-x-1 sm:h-[19px] sm:w-[19px]"
              />
            </button>

            <div className="mt-6 flex w-full items-center gap-4">
              <span aria-hidden="true" className="h-px flex-1 bg-white/35" />
              <span className="text-[13px] font-medium text-white/85">or</span>
              <span aria-hidden="true" className="h-px flex-1 bg-white/35" />
            </div>

            <p className="mt-4 text-[13.5px] font-medium text-white/90">
              Need help?{' '}
              <Link
                to="/help"
                className="inline-flex items-center gap-1.5 font-semibold text-white underline decoration-white/60 underline-offset-4 transition hover:text-blue-100 hover:decoration-white"
              >
                <span>Contact Support</span>
                <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </p>
          </div>
        </section>

        {/* Subtle bottom slide indicators above the animated wave crest */}
        <div className="relative z-20 mx-auto flex w-full max-w-[1280px] items-center justify-center px-5 pb-3 sm:px-8">
          <div
            role="tablist"
            aria-label="Hero background slides"
            className="flex items-center gap-2 rounded-full border border-white/25 bg-slate-950/25 px-3 py-2 backdrop-blur-md"
          >
            {HERO_SLIDES.map((slide, idx) => {
              const active = idx === activeSlide;
              return (
                <button
                  key={slide.src}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Show slide ${idx + 1}: ${slide.label}`}
                  onClick={() => setActiveSlide(idx)}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    active ? 'w-8 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Animated 3-layer liquid wave crest connecting Hero directly into Why This System */}
        <div
          aria-hidden="true"
          className="pointer-events-none relative z-20 h-[78px] w-full overflow-hidden sm:h-[104px]"
        >
          {/* Back bright sky-azure wave */}
          <div className="animate-wave-slow absolute inset-y-0 left-0 flex w-[200%] will-change-transform">
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#60A5FA]/45"
            >
              <path d="M0,72 C200,16 520,16 720,72 C920,128 1240,128 1440,72 L1440,160 L0,160 Z" />
            </svg>
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#60A5FA]/45"
            >
              <path d="M0,72 C200,16 520,16 720,72 C920,128 1240,128 1440,72 L1440,160 L0,160 Z" />
            </svg>
          </div>

          {/* Middle counter-flowing vibrant royal wave */}
          <div className="animate-wave-mid absolute inset-y-0 left-0 flex w-[200%] will-change-transform">
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#2563EB]/65"
            >
              <path d="M0,92 C220,144 500,144 720,92 C940,40 1220,40 1440,92 L1440,160 L0,160 Z" />
            </svg>
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#2563EB]/65"
            >
              <path d="M0,92 C220,144 500,144 720,92 C940,40 1220,40 1440,92 L1440,160 L0,160 Z" />
            </svg>
          </div>

          {/* Front cobalt wave seamlessly joined to the top of #why-this-system */}
          <div className="animate-wave-front absolute inset-y-0 left-0 flex w-[200%] will-change-transform">
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#0248D2]"
            >
              <path d="M0,84 C180,144 540,144 720,84 C900,24 1260,24 1440,84 L1440,160 L0,160 Z" />
            </svg>
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#0248D2]"
            >
              <path d="M0,84 C180,144 540,144 720,84 C900,24 1260,24 1440,84 L1440,160 L0,160 Z" />
            </svg>
          </div>
        </div>
      </div>

      <main className="-mt-[2px]">
        {/* WHY THIS SYSTEM — Editorial Cobalt Blue Numbered Grid */}
        <section
          id="why-this-system"
          className="relative overflow-hidden bg-gradient-to-b from-[#0248D2] via-[#013FC0] to-[#0142C6] text-white"
        >
          {/* Sweeping geometric cobalt arcs */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1440 780"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <circle cx="960" cy="180" r="680" fill="#0035A8" fillOpacity="0.45" />
            <circle cx="1180" cy="40" r="560" fill="#0E59EA" fillOpacity="0.24" />
            <path
              d="M620,780 C980,710 1280,530 1440,340 L1440,780 Z"
              fill="#1E6CFF"
              fillOpacity="0.22"
            />
            <path
              d="M840,780 C1120,730 1320,620 1440,480 L1440,780 Z"
              fill="#3B82F6"
              fillOpacity="0.18"
            />
          </svg>

          {/* Subtle monochrome-blue AAU Kennedy Library architectural silhouette in bottom-left */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-[210px] w-full max-w-[560px] overflow-hidden sm:h-[250px]"
          >
            <img
              src="/hero/aau-kennedy-library.jpg"
              alt=""
              className="h-full w-full object-cover object-bottom opacity-[0.22] mix-blend-luminosity grayscale contrast-125"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0142C6] via-[#0142C6]/35 to-[#0142C6]" />
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#0142C6]/45 to-[#0142C6]" />
          </div>

          <div className="relative z-10 mx-auto max-w-[1260px] px-6 py-12 sm:px-10 lg:py-14">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-stretch lg:gap-10">
              {/* Left Vertical Editorial Rail */}
              <div className="flex flex-col lg:col-span-4">
                <div className="flex items-center gap-3.5">
                  <span aria-hidden="true" className="h-px w-6 bg-white/55" />
                  <span className="text-[12px] font-semibold uppercase tracking-[0.16em] text-white/95">
                    WHY THIS SYSTEM
                  </span>
                </div>

                <div className="mt-6 flex flex-1 items-start gap-7 lg:mt-6 lg:items-center">
                  {/* Vertical hairline rail */}
                  <span
                    aria-hidden="true"
                    className="hidden h-[270px] w-px shrink-0 bg-white/45 lg:block"
                  />

                  <h2 className="vertical-editorial-title text-4xl font-extrabold leading-[1.03] tracking-[-0.03em] sm:text-5xl lg:text-[52px]">
                    <span className="block text-white">One request.</span>
                    <span className="block text-[#6DB1FF]">Every office.</span>
                  </h2>
                </div>
              </div>

              {/* Right 3x2 Numbered Editorial Grid */}
              <div className="lg:col-span-8">
                <div className="grid sm:grid-cols-2 md:grid-cols-3">
                  {FEATURE_STEPS.map((step, index) => {
                    const isSecondRow = index >= 3;
                    const isColLeft = index % 3 === 0;
                    const cellClasses = [
                      'group flex flex-col justify-between py-5 sm:py-6 md:px-6',
                      isColLeft ? 'md:pl-0' : 'md:border-l md:border-white/20',
                      isSecondRow
                        ? 'border-t border-white/20 md:pt-7'
                        : 'border-t border-white/15 first:border-t-0 sm:border-t-0 md:pb-7',
                    ].join(' ');

                    const handleStepClick = () => {
                      if (step.action === 'language') {
                        const currentIdx = LANGUAGES.findIndex((l) => l.code === activeLang);
                        const nextLang = LANGUAGES[(currentIdx + 1) % LANGUAGES.length];
                        handleLanguageSelect(nextLang.code);
                        return;
                      }
                      handlePrimarySignInClick();
                    };

                    return (
                      <div key={step.number} id={step.id} className={cellClasses}>
                        <div>
                          <span className="block text-3xl font-bold leading-none tracking-[-0.03em] text-[#6CAEFF]/90 sm:text-[38px]">
                            {step.number}
                          </span>
                          <h3 className="mt-3 text-[17.5px] font-bold tracking-[-0.01em] text-white">
                            {step.title}
                          </h3>
                          <p className="mt-2 max-w-[230px] text-[13.5px] leading-relaxed text-blue-100/85">
                            {step.description}
                          </p>
                        </div>

                        <div className="mt-5">
                          {step.action === 'verify' ? (
                            <Link
                              to="/verify"
                              aria-label={`${step.title}: Open verification page`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/40 text-white transition-all duration-200 hover:border-white hover:bg-white hover:text-[#0044C9] group-hover:border-white/80"
                            >
                              <ArrowRight
                                aria-hidden="true"
                                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                              />
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={handleStepClick}
                              aria-label={
                                step.action === 'language'
                                  ? `${step.title}: Switch language`
                                  : `${step.title}: Sign in`
                              }
                              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/40 text-white transition-all duration-200 hover:border-white hover:bg-white hover:text-[#0044C9] group-hover:border-white/80"
                            >
                              <ArrowRight
                                aria-hidden="true"
                                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Animated Water-Flow Wave Footer (Seamless Cobalt Transition) */}
      <footer className="relative overflow-hidden bg-[#0142C6] text-white">
        {/* Seamless 3-layer flowing cobalt-blue wave crest */}
        <div
          aria-hidden="true"
          className="relative h-[104px] w-full overflow-hidden sm:h-[132px]"
        >
          {/* Back bright sky-azure wave */}
          <div className="animate-wave-slow absolute inset-y-0 left-0 flex w-[200%] will-change-transform">
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#60A5FA]/45"
            >
              <path d="M0,72 C200,16 520,16 720,72 C920,128 1240,128 1440,72 L1440,160 L0,160 Z" />
            </svg>
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#60A5FA]/45"
            >
              <path d="M0,72 C200,16 520,16 720,72 C920,128 1240,128 1440,72 L1440,160 L0,160 Z" />
            </svg>
          </div>

          {/* Middle counter-flowing vivid azure wave */}
          <div className="animate-wave-mid absolute inset-y-0 left-0 flex w-[200%] will-change-transform">
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#2563EB]/70"
            >
              <path d="M0,92 C220,144 500,144 720,92 C940,40 1220,40 1440,92 L1440,160 L0,160 Z" />
            </svg>
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#2563EB]/70"
            >
              <path d="M0,92 C220,144 500,144 720,92 C940,40 1220,40 1440,92 L1440,160 L0,160 Z" />
            </svg>
          </div>

          {/* Front deep cobalt-sapphire wave seamlessly joined to footer body */}
          <div className="animate-wave-front absolute inset-y-0 left-0 flex w-[200%] will-change-transform">
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#0744AD]"
            >
              <path d="M0,84 C180,144 540,144 720,84 C900,24 1260,24 1440,84 L1440,160 L0,160 Z" />
            </svg>
            <svg
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              className="h-full w-1/2 shrink-0 fill-[#0744AD]"
            >
              <path d="M0,84 C180,144 540,144 720,84 C900,24 1260,24 1440,84 L1440,160 L0,160 Z" />
            </svg>
          </div>
        </div>

        {/* Rich Cobalt-Sapphire Footer Body */}
        <div className="-mt-[2px] bg-gradient-to-b from-[#0744AD] via-[#063A96] to-[#042D7A]">
          <div className="mx-auto max-w-[1220px] px-6 pt-12 pb-12 sm:px-8 lg:pt-14 lg:pb-14">
            <div className="grid gap-10 lg:grid-cols-12 lg:gap-8">
              {/* Left Brand & Editorial Lead */}
              <div className="lg:col-span-5 lg:border-r lg:border-white/20 lg:pr-8">
                <div className="flex items-center gap-4">
                  <img
                    src="/aau-logo.jpg"
                    alt="Addis Ababa University seal"
                    className="h-14 w-14 shrink-0 rounded-full bg-white object-cover p-0.5 shadow-md"
                  />
                  <span aria-hidden="true" className="h-10 w-px bg-white/30" />
                  <div className="leading-tight">
                    <p className="text-[16px] font-bold tracking-tight text-white">
                      Addis Ababa University
                    </p>
                    <p className="mt-0.5 text-[12.5px] font-medium text-blue-100/90">
                      አዲስ አበባ ዩኒቨርሲቲ
                    </p>
                  </div>
                </div>

                <p className="font-editorial mt-5 text-2xl italic font-medium leading-[1.25] text-white sm:text-[26px]">
                  Student clearance, simplified.
                </p>
              </div>

              {/* Right 3-column Navigation & Registrar Office Numbers */}
              <div className="grid gap-8 sm:grid-cols-3 lg:col-span-7 lg:pl-4">
                <div>
                  <h3 className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-white">
                    Clearance Services
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-[13.5px] font-medium text-blue-100/95">
                    {CLEARANCE_CARDS.map(({ label }) => (
                      <li key={label}>
                        <button
                          type="button"
                          onClick={handlePrimarySignInClick}
                          className="transition-colors hover:text-white hover:underline underline-offset-4"
                        >
                          {label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-white">
                    Quick links
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-[13.5px] font-medium text-blue-100/95">
                    <li>
                      <button
                        type="button"
                        onClick={handlePrimarySignInClick}
                        className="transition-colors hover:text-white hover:underline underline-offset-4"
                      >
                        Sign in
                      </button>
                    </li>
                    <li>
                      <Link
                        to="/verify"
                        className="transition-colors hover:text-white hover:underline underline-offset-4"
                      >
                        Verify a document
                      </Link>
                    </li>
                    <li>
                      <a
                        href="#why-this-system"
                        className="transition-colors hover:text-white hover:underline underline-offset-4"
                      >
                        How it works
                      </a>
                    </li>
                    <li>
                      <Link
                        to="/help"
                        className="transition-colors hover:text-white hover:underline underline-offset-4"
                      >
                        Help &amp; ICT
                      </Link>
                    </li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-white">
                    Registrar office
                  </h3>
                  <dl className="mt-4 space-y-3">
                    {OFFICE_NUMBERS.map((item) => (
                      <div key={item.office}>
                        <dt className="text-[11.5px] font-medium text-blue-200/85">{item.office}</dt>
                        <dd className="mt-0.5 text-[13.5px] font-semibold text-white">
                          {item.phone}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            </div>

            {/* Bottom Legal Bar */}
            <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-6 text-[12px] font-medium text-blue-100/90">
              <p>© 2026 Addis Ababa University. Office of the Registrar</p>
              <div className="flex flex-wrap items-center gap-5">
                <Link to="/privacy" className="transition-colors hover:text-white">
                  Privacy Policy
                </Link>
                <span aria-hidden="true" className="text-white/30">
                  |
                </span>
                <Link to="/accessibility" className="transition-colors hover:text-white">
                  Terms of Use
                </Link>
                <span aria-hidden="true" className="text-white/30">
                  |
                </span>
                <Link to="/help" className="transition-colors hover:text-white">
                  Contact Us
                </Link>
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* Sign-In Dialog (Google OAuth + Dev Account Picker when DEV_LOGIN_ENABLED=true) */}
      <Dialog
        open={signInOpen}
        title="Sign in to AAU Clearance"
        onClose={() => setSignInOpen(false)}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            Students, approving officers, and administrators sign in through the same entrance using
            their <strong>@aau.edu.et</strong> Google account. Sessions end after 30 minutes of
            inactivity.
          </p>

          {(error || gisError) && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-status-danger"
            >
              {error || gisError}
            </div>
          )}

          {clientIdConfigured ? (
            <div className="w-full max-w-full space-y-2 overflow-hidden">
              <div
                ref={googleBtnRef}
                aria-label="Sign in with Google"
                className="flex min-h-[44px] w-full max-w-full items-center justify-center overflow-hidden"
              />
              {gisStatus === 'loading' && (
                <p className="text-center text-xs text-slate-500">Loading Google Sign-In…</p>
              )}
              {busy && (
                <p className="text-center text-xs font-medium text-[#1848B8]">
                  Verifying your @aau.edu.et account…
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleGoogleCredential(window.__AAU_GOOGLE_ID_TOKEN__ || '')}
              className="group flex min-h-[52px] w-full items-center justify-between gap-3 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm text-[#0D2554] shadow-sm transition-all hover:border-blue-300 hover:bg-slate-50/70 disabled:opacity-60"
            >
              <span className="flex items-center gap-3.5">
                <GoogleMark className="h-5 w-5" />
                <span aria-hidden="true" className="h-5 w-px bg-slate-200" />
                <span>
                  {busy ? (
                    <span className="font-semibold">Signing in…</span>
                  ) : (
                    <>
                      <span className="font-medium">Sign in with </span>
                      <span className="font-bold">AAU Gmail</span>
                    </>
                  )}
                </span>
              </span>
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#1848B8] transition-transform duration-200 group-hover:translate-x-0.5"
              />
            </button>
          )}

          <div className="flex items-center gap-3 pt-1">
            <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium text-slate-400">or</span>
            <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
          </div>

          <p className="text-center text-xs text-slate-500">
            Need help?{' '}
            <Link
              to="/help"
              onClick={() => setSignInOpen(false)}
              className="inline-flex items-center gap-1 font-semibold text-[#185CEB] hover:underline"
            >
              <span>Contact Support</span>
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </p>

          {devUsers && devUsers.length > 0 && (
            <DevLoginPicker initialUsers={devUsers} onSignedIn={finishSignIn} />
          )}
        </div>
      </Dialog>
    </div>
  );
}
