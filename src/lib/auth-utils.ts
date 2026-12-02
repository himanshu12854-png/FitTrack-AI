import { auth } from './auth';
import { connectDB } from './db';
import User from '@/models/User';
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
  if (!session?.user?.id) {
    throw new Error('Unauthorized');
  }
  return session.user;
}

/**
 * Always checks MongoDB directly so manual DB changes or promotions/demotions
 * take effect immediately and cannot be spoofed via client/session state.
 */
export async function isUserAdmin(userId: string): Promise<boolean> {
  await connectDB();
  const user = await User.findById(userId).select('role').lean();
  return user?.role === 'admin';
}

export async function requireAdmin() {
  const sessionUser = await requireAuth();
  const admin = await isUserAdmin(sessionUser.id!);
  if (!admin) {
    throw new Error('Forbidden');
  }
  return sessionUser;
}

