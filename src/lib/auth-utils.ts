import { headers } from 'next/headers';
import { auth } from './auth';
import { connectDB } from './db';
import User from '@/models/User';
import { authenticateWithFirebaseToken } from './firebase-user';
export { hashPassword, verifyPassword } from './password';

export async function getAuthSession() {
  try {
    const session = await auth();
    return session;
  } catch {
    return null;
  }
}

export async function requireAuth() {
  const session = await getAuthSession();
  if (session?.user?.id) {
    return session.user;
  }

  // Also support direct Firebase Bearer token verification on API routes
  try {
    const reqHeaders = await headers();
    const authHeader = reqHeaders.get('authorization') || reqHeaders.get('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        return await authenticateWithFirebaseToken(token);
      }
    }
  } catch {
    // Fall through to Unauthorized
  }

  throw new Error('Unauthorized');
}

/**
 * Always checks MongoDB directly so manual DB changes or promotions/demotions
 * take effect immediately and cannot be spoofed via client/session state.
 */
export async function isUserSuperadmin(userId: string): Promise<boolean> {
  await connectDB();
  const user = await User.findById(userId).select('role').lean();
  return user?.role === 'superadmin' || user?.role === 'admin';
}

export async function isUserAdmin(userId: string): Promise<boolean> {
  await connectDB();
  const user = await User.findById(userId).select('role').lean();
  return user?.role === 'admin' || user?.role === 'superadmin';
}

export async function requireAdmin() {
  const sessionUser = await requireAuth();
  const admin = await isUserAdmin(sessionUser.id!);
  if (!admin) {
    throw new Error('Forbidden');
  }
  return sessionUser;
}

export async function requireSuperadmin() {
  const sessionUser = await requireAuth();
  const superadmin = await isUserSuperadmin(sessionUser.id!);
  if (!superadmin) {
    throw new Error('Forbidden');
  }
  return sessionUser;
}
