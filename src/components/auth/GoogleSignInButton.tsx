'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { signIn } from 'next-auth/react';
import { waitForPendingLogout } from '@/lib/client-logout';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  consumeGoogleRedirectToken,
  getFriendlyFirebaseError,
  GOOGLE_REDIRECT_PENDING_KEY,
  isFirebaseClientConfigured,
  isGoogleRedirectPending,
  isInAppBrowser,
  isMobileBrowser,
  signInWithGoogle,
  subscribeFirebaseAuthState,
} from '@/lib/firebase-client';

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
  const [checkingRedirect, setCheckingRedirect] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const redirectCheckedRef = useRef(false);
  const exchangingRef = useRef(false);

  const exchangeTokenForSession = async (idToken: string) => {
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
        console.error('[auth] NextAuth firebase signIn returned error:', res.error);
        throw new Error('Could not verify your Google account. Please try again.');
      }
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      router.replace(callbackUrl);
      router.refresh();
    } catch (err) {
      exchangingRef.current = false;
      console.error('[auth] Firebase session exchange failed:', {
        message: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  useEffect(() => {
    router.prefetch(callbackUrl);
    // Detect browser environment only after mount so SSR and initial client HTML match.
    setIsMobile(isMobileBrowser());
    setInAppBrowser(isInAppBrowser());

    if (!isFirebaseClientConfigured()) return;

    const unsubscribe = subscribeFirebaseAuthState(async (user) => {
      const redirectPending = isGoogleRedirectPending();
      if (redirectPending) {
        console.log('[auth] onAuthStateChanged fired after Google redirect:', {
          hasUser: Boolean(user),
          uid: user?.uid ?? null,
          alreadyExchanging: exchangingRef.current,
        });
      }
      if (!user || exchangingRef.current || !redirectPending) {
        return;
      }
      try {
        setLoading(true);
        const token = await user.getIdToken();
        await exchangeTokenForSession(token);
      } catch (err) {
        const fbErr = err as { code?: string; message?: string } | null;
        console.error('[auth] onAuthStateChanged session sync failed:', {
          code: fbErr?.code ?? 'unknown',
          message: fbErr?.message ?? String(err),
        });
        onError?.(getFriendlyFirebaseError(err));
      } finally {
        setLoading(false);
      }
    });

    if (!redirectCheckedRef.current) {
      redirectCheckedRef.current = true;
      setCheckingRedirect(true);

      consumeGoogleRedirectToken()
        .then(async (token) => {
          if (!token) return;
          setLoading(true);
          await exchangeTokenForSession(token);
        })
        .catch((err) => {
          const fbErr = err as { code?: string; message?: string } | null;
          console.error('[auth] Google redirect sign-in failed:', {
            code: fbErr?.code ?? 'unknown',
            message: fbErr?.message ?? String(err),
          });
          onError?.(getFriendlyFirebaseError(err));
        })
        .finally(() => {
          setCheckingRedirect(false);
          if (!exchangingRef.current) {
            setLoading(false);
          }
        });
    }

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGoogleSignIn = async () => {
    if (inAppBrowser) {
      onError?.(
        'Google Sign-In is blocked inside in-app browsers (WhatsApp, Instagram, Facebook). Please open this page in Chrome or Safari.'
      );
      return;
    }

    if (!isFirebaseClientConfigured()) {
      onError?.('Google Sign-In is not configured yet. Add Firebase environment variables first.');
      return;
    }

    try {
      setLoading(true);
      const idToken = await signInWithGoogle({ isMobile });
      if (idToken) {
        await exchangeTokenForSession(idToken);
      }
    } catch (err) {
      const fbErr = err as { code?: string; message?: string } | null;
      console.error('[auth] Google sign-in error:', {
        code: fbErr?.code ?? 'unknown',
        message: fbErr?.message ?? String(err),
      });
      onError?.(getFriendlyFirebaseError(err));
    } finally {
      setLoading(false);
    }
  };

  const isBusy = loading || checkingRedirect;

  return (
    <div className="space-y-2.5">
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

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={isBusy || inAppBrowser}
        className="min-h-[44px] w-full py-2.5 px-4 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-sm font-semibold transition shadow-xs disabled:opacity-50 flex items-center justify-center gap-2.5"
      >
        {isBusy ? (
          <RefreshCw className="w-4 h-4 animate-spin text-slate-500" />
        ) : (
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
        )}
        <span>{isBusy ? 'Completing Google sign-in...' : 'Continue with Google'}</span>
      </button>
    </div>
  );
}
