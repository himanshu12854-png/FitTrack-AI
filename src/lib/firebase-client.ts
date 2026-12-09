'use client';

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  // Hardcoded to the Firebase Hosting authDomain so stale deployment env vars
  // (e.g. old Netlify/Vercel domains) cannot cause redirect_uri_mismatch.
  authDomain: 'fittrack-ai-1d96c.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const GOOGLE_REDIRECT_PENDING_KEY = 'fittrack_google_redirect_pending';

export function isFirebaseClientConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

function getFirebaseApp(): FirebaseApp {
  if (!isFirebaseClientConfigured()) {
    throw new Error('Firebase client configuration is missing.');
  }
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|LinkedInApp|Twitter|TikTok|BytedanceWebview|; wv\)/i.test(
    navigator.userAgent
  );
}

export function getFriendlyFirebaseError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before finishing. Please try again.';
    case 'auth/popup-blocked':
      return 'Pop-up was blocked by your browser. Redirecting to Google sign-in...';
    case 'auth/redirect-cancelled-by-user':
      return 'Google sign-in was cancelled. Please try again.';
    case 'auth/redirect-operation-pending':
      return 'A Google sign-in is already in progress. Please wait a moment.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google. Please check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Google Sign-In is not enabled in Firebase Console yet. Enable Authentication → Sign-in method → Google and verify your NEXT_PUBLIC_FIREBASE_* keys.';
    default:
      return error instanceof Error ? error.message : 'Unable to sign in with Google right now.';
  }
}

function logFirebaseAuthError(context: string, error: unknown): void {
  const err = error as { code?: string; message?: string } | null;
  console.error(`[firebase-auth] ${context}:`, {
    code: err?.code ?? 'unknown',
    message: err?.message ?? String(error),
  });
}

function markGoogleRedirectPending(pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
    } else {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function isGoogleRedirectPending(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Signs in with Google using signInWithPopup on desktop and falling back to
 * signInWithRedirect on mobile or when popups are blocked.
 * Returns the Firebase ID token when popup succeeds, or null if a redirect started.
 */
export async function signInWithGoogle(options?: { isMobile?: boolean }): Promise<string | null> {
  const auth = getFirebaseAuth();
  const mobile = options?.isMobile ?? isMobileBrowser();

  if (mobile) {
    try {
      markGoogleRedirectPending(true);
      await signInWithRedirect(auth, googleProvider);
      return null;
    } catch (error: unknown) {
      markGoogleRedirectPending(false);
      logFirebaseAuthError('signInWithRedirect failed', error);
      throw error;
    }
  }

  try {
    const credential = await signInWithPopup(auth, googleProvider);
    markGoogleRedirectPending(false);
    return await credential.user.getIdToken();
  } catch (error: unknown) {
    logFirebaseAuthError('signInWithPopup failed', error);
    const code = (error as { code?: string } | null)?.code;
    if (code === 'auth/popup-blocked') {
      try {
        markGoogleRedirectPending(true);
        await signInWithRedirect(auth, googleProvider);
        return null;
      } catch (redirectError: unknown) {
        markGoogleRedirectPending(false);
        logFirebaseAuthError('signInWithRedirect fallback failed', redirectError);
        throw redirectError;
      }
    }
    throw error;
  }
}

export async function consumeGoogleRedirectToken(): Promise<string | null> {
  if (!isFirebaseClientConfigured()) return null;
  try {
    const auth = getFirebaseAuth();
    const result = await getRedirectResult(auth);
    if (!result?.user) return null;
    markGoogleRedirectPending(false);
    return await result.user.getIdToken();
  } catch (error: unknown) {
    markGoogleRedirectPending(false);
    logFirebaseAuthError('getRedirectResult failed', error);
    throw error;
  }
}

export function subscribeFirebaseAuthState(
  callback: (user: FirebaseUser | null) => void
): () => void {
  if (!isFirebaseClientConfigured()) {
    return () => {};
  }
  return onAuthStateChanged(getFirebaseAuth(), callback);
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseClientConfigured()) return;
  try {
    await firebaseSignOut(getFirebaseAuth());
  } catch {
    // Ignore if already signed out
  }
}
