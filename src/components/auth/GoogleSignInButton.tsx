'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { useRouter } from 'next/navigation';
import { signIn } from 'next-auth/react';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { waitForPendingLogout } from '@/lib/client-logout';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  getFirebaseAuth,
  getFriendlyFirebaseError,
  isFirebaseClientConfigured,
  isInAppBrowser,
} from '@/lib/firebase-client';

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
}

interface GoogleIdInitializeConfig {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  use_fedcm_for_prompt?: boolean;
}

interface GoogleButtonConfiguration {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: number | string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: GoogleIdInitializeConfig) => void;
          renderButton: (parent: HTMLElement, options: GoogleButtonConfiguration) => void;
          cancel?: () => void;
        };
      };
    };
  }
}

interface GoogleSignInButtonProps {
  onError?: (message: string) => void;
  callbackUrl?: string;
}

export default function GoogleSignInButton({
  onError,
  callbackUrl = '/dashboard',
}: GoogleSignInButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const exchangingRef = useRef(false);
  const onErrorRef = useRef(onError);
  const initializedRef = useRef(false);
  const lastRenderedWidthRef = useRef(0);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || '';

  const exchangeTokenForSession = useCallback(
    async (idToken: string) => {
      if (exchangingRef.current) return;
      exchangingRef.current = true;
      const SESSION_EXCHANGE_TIMEOUT_MS = 15_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await waitForPendingLogout();
        const res = await Promise.race([
          signIn('firebase', {
            idToken,
            redirect: false,
            callbackUrl,
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('Sign-in verification timed out. Please try again.')),
              SESSION_EXCHANGE_TIMEOUT_MS
            );
          }),
        ]);
        if (res?.error) {
          console.error('[auth] NextAuth firebase signIn failed:', {
            code: res.error,
            message: 'NextAuth firebase provider rejected the ID token.',
          });
          throw new Error('Could not verify your Google account. Please try again.');
        }
        router.replace(callbackUrl);
        router.refresh();
      } catch (err) {
        exchangingRef.current = false;
        const authErr = err as { code?: string; message?: string } | null;
        console.error('[auth] Firebase session exchange failed:', {
          code: authErr?.code ?? 'unknown',
          message: authErr?.message ?? String(err),
        });
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    [callbackUrl, router]
  );

  const handleCredentialResponse = useCallback(
    async (response: GoogleCredentialResponse) => {
      if (inAppBrowser) {
        onErrorRef.current?.(
          'Google Sign-In is blocked inside in-app browsers (WhatsApp, Instagram, Facebook). Please open this page in Chrome or Safari.'
        );
        return;
      }

      if (!isFirebaseClientConfigured()) {
        const errMsg = 'Google Sign-In is not configured yet. Add Firebase environment variables first.';
        console.error('[auth] Google sign-in config error:', {
          code: 'auth/configuration-missing',
          message: errMsg,
        });
        onErrorRef.current?.(errMsg);
        return;
      }

      if (!response?.credential) {
        console.error('[auth] Google Identity Services returned no credential:', {
          code: 'auth/missing-credential',
          message: 'No Google ID credential was returned.',
        });
        onErrorRef.current?.('Google did not return a valid credential. Please try again.');
        return;
      }

      try {
        setLoading(true);
        const cred = GoogleAuthProvider.credential(response.credential);
        const result = await signInWithCredential(getFirebaseAuth(), cred);
        const idToken = await result.user.getIdToken();
        await exchangeTokenForSession(idToken);
      } catch (err) {
        const fbErr = err as { code?: string; message?: string } | null;
        console.error('[auth] Google sign-in error:', {
          code: fbErr?.code ?? 'unknown',
          message: fbErr?.message ?? String(err),
        });
        onErrorRef.current?.(getFriendlyFirebaseError(err));
      } finally {
        setLoading(false);
      }
    },
    [exchangeTokenForSession, inAppBrowser]
  );

  const renderGoogleButton = useCallback((force = false) => {
    const gsi = window.google?.accounts?.id;
    const container = buttonContainerRef.current;
    if (!gsi || !container || !googleClientId || inAppBrowser) {
      return;
    }

    const containerWidth = container.offsetWidth || 360;
    if (!force && Math.abs(containerWidth - lastRenderedWidthRef.current) < 4) {
      return;
    }

    if (!initializedRef.current) {
      gsi.initialize({
        client_id: googleClientId,
        callback: handleCredentialResponse,
        use_fedcm_for_prompt: true,
      });
      initializedRef.current = true;
    }

    lastRenderedWidthRef.current = containerWidth;
    container.innerHTML = '';
    gsi.renderButton(container, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      width: containerWidth,
    });
  }, [googleClientId, handleCredentialResponse, inAppBrowser]);

  useEffect(() => {
    // Detect browser environment only after mount so SSR and initial client HTML match.
    setInAppBrowser(isInAppBrowser());
  }, []);

  useEffect(() => {
    if (window.google?.accounts?.id) {
      setScriptLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!scriptLoaded || inAppBrowser || !googleClientId) return;
    renderGoogleButton(true);

    const container = buttonContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      renderGoogleButton(false);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [googleClientId, inAppBrowser, renderGoogleButton, scriptLoaded]);

  return (
    <div className="space-y-2.5">
      {!inAppBrowser && googleClientId && (
        <Script
          src="https://accounts.google.com/gsi/client"
          strategy="afterInteractive"
          onLoad={() => setScriptLoaded(true)}
          onError={() => {
            console.error('[auth] Failed to load Google Identity Services script:', {
              code: 'auth/gsi-script-load-failed',
              message: 'Could not load https://accounts.google.com/gsi/client.',
            });
            onError?.('Unable to load Google Sign-In. Please check your connection and try again.');
          }}
        />
      )}

      {inAppBrowser && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg flex items-start gap-2">
          <ExternalLink className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            You&apos;re using an in-app browser (WhatsApp, Instagram, or Facebook). Google blocks
            sign-in here — tap the menu (<strong>⋯</strong>) and select{' '}
            <strong>Open in Chrome</strong> or <strong>Open in Safari</strong>.
          </span>
        </div>
      )}

      {!googleClientId && !inAppBrowser && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg">
          Google Sign-In is not configured yet. Set <code>NEXT_PUBLIC_GOOGLE_CLIENT_ID</code>.
        </div>
      )}

      {loading ? (
        <div className="min-h-[44px] w-full py-2.5 px-4 bg-white text-slate-700 border border-slate-200 rounded-xl text-sm font-semibold flex items-center justify-center gap-2.5">
          <RefreshCw className="w-4 h-4 animate-spin text-slate-500" />
          <span>Completing Google sign-in...</span>
        </div>
      ) : (
        !inAppBrowser &&
        googleClientId && <div ref={buttonContainerRef} className="w-full min-h-[44px]" />
      )}
    </div>
  );
}
