import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
  isSuperadmin: boolean;
}

const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);

const firebaseJWKS = createRemoteJWKSet(FIREBASE_JWKS_URL);

function getFirebaseProjectId(): string {
  const projectId =
    process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new Error(
      'FIREBASE_PROJECT_ID (or NEXT_PUBLIC_FIREBASE_PROJECT_ID) is not configured.'
    );
  }
  return projectId.trim();
}

/**
 * Verifies a Firebase ID token using Google's public JWKS and `jose` (pure ESM,
 * no CommonJS `jwks-rsa` or `firebase-admin` dependency).
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }

  const projectId = getFirebaseProjectId();
  const { payload } = await jwtVerify(idToken, firebaseJWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ['RS256'],
  });

  const uid = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : null;
  if (!uid) {
    throw new Error('Firebase ID token is missing a valid subject (uid).');
  }

  const email =
    typeof payload.email === 'string' && payload.email.trim()
      ? payload.email.toLowerCase().trim()
      : null;
  if (!email) {
    throw new Error('Firebase account does not have an email address.');
  }

  const name =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : email.split('@')[0] || 'FitTrack User';

  const picture = typeof payload.picture === 'string' ? payload.picture : undefined;
  const emailVerified = Boolean(payload.email_verified);
  const isSuperadmin = payload.role === 'superadmin' || payload.superadmin === true;

  return {
    uid,
    email,
    emailVerified,
    name,
    picture,
    isSuperadmin,
  };
}
