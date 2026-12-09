'use client';

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  // Hardcoded to the Vercel domain so /__/auth/* is served same-origin via
  // vercel.json rewrites and stale env vars cannot cause redirect_uri_mismatch.
  authDomain: 'fit-track-ai-weld.vercel.app',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

let cachedAuth: Auth | null = null;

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
  if (cachedAuth) {
    return cachedAuth;
  }
  const app = getFirebaseApp();
  try {
    // Do not pass popupRedirectResolver so Firebase never loads /__/auth/iframe.
    cachedAuth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    });
  } catch {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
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
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google. Please check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/invalid-credential':
      return 'Google sign-in credential was rejected. Please try again.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Google Sign-In is not enabled in Firebase Console yet. Enable Authentication → Sign-in method → Google and verify your NEXT_PUBLIC_FIREBASE_* keys.';
    default:
      return error instanceof Error ? error.message : 'Unable to sign in with Google right now.';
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
