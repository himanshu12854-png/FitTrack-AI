import { connectDB } from './db';
import User, { type IUser } from '@/models/User';
import { verifyFirebaseIdToken } from './firebase-verify';

/**
 * Verifies a Firebase ID token and finds or creates the corresponding MongoDB user.
 * Links existing email/password accounts by email on first Google sign-in.
 * Superadmin role is synced ONLY from verified server-side claims or DB, never client input.
 */
export async function authenticateWithFirebaseToken(idToken: string): Promise<{
  id: string;
  name: string;
  username: string | null;
  email: string;
  role: 'user' | 'admin' | 'superadmin';
  image?: string;
  hasPassword: boolean;
}> {
  const verified = await verifyFirebaseIdToken(idToken);
  await connectDB();

  let user: IUser | null = await User.findOne({ firebaseUid: verified.uid });

  if (!user) {
    const existingByEmail = await User.findOne({ email: verified.email });
    if (existingByEmail) {
      if (!verified.emailVerified) {
        throw new Error('Firebase email is not verified.');
      }
      user = existingByEmail;
    }
  }

  if (!user) {
    user = await User.create({
      name: verified.name,
      email: verified.email,
      firebaseUid: verified.uid,
      image: verified.picture,
      role: verified.isSuperadmin ? 'superadmin' : 'user',
      emailVerified: verified.emailVerified ? new Date() : undefined,
    });
  } else {
    let dirty = false;
    if (!user.firebaseUid) {
      user.firebaseUid = verified.uid;
      dirty = true;
    }
    if (!user.image && verified.picture) {
      user.image = verified.picture;
      dirty = true;
    }
    if (!user.emailVerified && verified.emailVerified) {
      user.emailVerified = new Date();
      dirty = true;
    }
    if (verified.isSuperadmin && user.role !== 'superadmin') {
      user.role = 'superadmin';
      dirty = true;
    }
    if (dirty) {
      await user.save();
    }
  }

  return {
    id: user._id.toString(),
    name: user.name,
    username: user.username || null,
    email: user.email,
    role: user.role || 'user',
    image: user.image,
    hasPassword: Boolean(user.password),
  };
}
