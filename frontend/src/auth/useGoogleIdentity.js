import { useEffect, useRef, useState } from 'react';

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

export function getConfiguredGoogleClientId() {
  const raw = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (!raw || raw.startsWith('your-google-oauth')) return '';
  return raw;
}

function loadGisScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);

  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`);
    const finishCheck = () => {
      if (window.google?.accounts?.id) {
        resolve(window.google.accounts.id);
      } else {
        reject(new Error('Google Identity Services did not initialize.'));
      }
    };

    if (existing) {
      // Wait briefly if the async defer script in index.html is still loading
      let attempts = 0;
      const poll = window.setInterval(() => {
        attempts += 1;
        if (window.google?.accounts?.id) {
          window.clearInterval(poll);
          resolve(window.google.accounts.id);
        } else if (attempts >= 40) {
          window.clearInterval(poll);
          reject(new Error('Timed out loading Google Sign-In. Check your internet connection.'));
        }
      }, 125);
      existing.addEventListener('error', () => {
        window.clearInterval(poll);
        reject(new Error('Could not load Google Sign-In script.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = finishCheck;
    script.onerror = () => reject(new Error('Could not load Google Sign-In script.'));
    document.head.appendChild(script);
  });
}

/**
 * Loads Google Identity Services (GIS), initializes ID-token flow using
 * VITE_GOOGLE_CLIENT_ID, and renders the official Google Sign-In button
 * into the provided container ref whenever `active` is true.
 */
export function useGoogleIdentity({ active, containerRef, onCredential, onError }) {
  const clientId = getConfiguredGoogleClientId();
  const [status, setStatus] = useState(clientId ? 'loading' : 'unconfigured');
  const [loadError, setLoadError] = useState(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onCredentialRef.current = onCredential;
    onErrorRef.current = onError;
  }, [onCredential, onError]);

  useEffect(() => {
    if (!active) return undefined;
    if (!clientId) {
      setStatus('unconfigured');
      return undefined;
    }

    let cancelled = false;
    setStatus('loading');
    setLoadError(null);

    loadGisScript()
      .then((gis) => {
        if (cancelled) return;
        gis.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response?.credential) {
              onCredentialRef.current?.(response.credential);
            } else {
              onErrorRef.current?.('Google sign-in did not return an ID token. Please try again.');
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          hd: 'aau.edu.et',
          ux_mode: 'popup',
        });

        const renderGisButton = () => {
          const el = containerRef.current;
          if (!el || cancelled) return;
          el.innerHTML = '';
          const viewportSafeMax = Math.max(200, (window.innerWidth || 360) - 64);
          const measured = Math.floor(el.getBoundingClientRect().width || el.clientWidth || 0);
          const available =
            measured > 0 ? Math.min(measured, viewportSafeMax) : Math.min(340, viewportSafeMax);
          const width = Math.min(380, Math.max(200, available));
          gis.renderButton(el, {
            type: 'standard',
            theme: 'outline',
            size: 'large',
            shape: 'pill',
            text: 'signin_with',
            logo_alignment: 'left',
            width,
          });
        };

        renderGisButton();
        setStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        setLoadError(err?.message || 'Unable to load Google Sign-In.');
      });

    return () => {
      cancelled = true;
    };
  }, [active, clientId, containerRef]);

  return {
    clientIdConfigured: Boolean(clientId),
    gisStatus: status,
    gisError: loadError,
  };
}
