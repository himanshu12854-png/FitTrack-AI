import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { connectDB } from './db';
import User from '@/models/User';
import authConfig from '@/auth.config';
import { verifyPassword } from './password';
import { authenticateWithFirebaseToken } from './firebase-user';
import { checkRateLimit, getClientIp } from './rate-limit';

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      id: 'credentials',
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const normalizedEmail = (credentials.email as string).toLowerCase().trim();
        const clientIp = request instanceof Request ? getClientIp(request) : 'unknown';
        const rate = await checkRateLimit(
          `login:${clientIp}:${normalizedEmail}`,
          10,
          10 * 60_000
        );
        if (!rate.allowed) {
          return null;
        }

        await connectDB();

        const user = await User.findOne({
          email: normalizedEmail,
        })
          .select('_id name username email role image password')
          .lean();

        if (!user || !user.password) {
          return null;
        }

        const isPasswordMatch = await verifyPassword(
          credentials.password as string,
          user.password
        );

        if (!isPasswordMatch) {
          return null;
        }

        return {
          id: user._id.toString(),
          name: user.name,
          username: user.username || null,
          email: user.email,
          role: user.role || 'user',
          image: user.image,
        };
      },
    }),
    Credentials({
      id: 'firebase',
      name: 'firebase',
      credentials: {
        idToken: { label: 'Firebase ID Token', type: 'text' },
      },
      async authorize(credentials) {
        const idToken = credentials?.idToken;
        if (!idToken || typeof idToken !== 'string') {
          return null;
        }
        try {
          return await authenticateWithFirebaseToken(idToken);
        } catch (err) {
          console.error('[auth] Firebase token verification failed:', err);
          return null;
        }
      },
    }),
  ],
  // Required in every environment. Never ship a fallback secret in source.
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
});
