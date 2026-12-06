import type { NextAuthConfig } from 'next-auth';

// This configuration is safe to use in Next.js Proxy because it does not
// import database or password-hashing code.
const authConfig = {
  providers: [],
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
  // Netlify forwards requests through its own host/proxy layer. Explicitly
  // trust that host so Auth.js can serve sign-in and session endpoints.
  trustHost: true,
  pages: {
    signIn: '/login',
    error: '/login',
  },
  session: {
    strategy: 'jwt',
    // Persist session cookie across browser restarts for 30 days
    maxAge: 30 * 24 * 60 * 60,
    updateAge: 24 * 60 * 60,
  },
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id;
        token.username = (user as { username?: string | null }).username || null;
        token.role = (user as { role?: string }).role || 'user';
        // Google/Firebase accounts are created without a local password.
        // Credentials sign-ins always have one, so default to true.
        token.hasPassword = (user as { hasPassword?: boolean }).hasPassword ?? true;
      }
      if (trigger === 'update' && session) {
        if (session.username) {
          token.username = session.username;
        }
        if (typeof (session as { hasPassword?: boolean }).hasPassword === 'boolean') {
          token.hasPassword = (session as { hasPassword?: boolean }).hasPassword;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token?.id) {
        session.user.id = token.id as string;
        (session.user as { username?: string | null }).username =
          (token.username as string | null) ?? null;
        (session.user as { role?: string }).role = (token.role as string) || 'user';
        (session.user as { hasPassword?: boolean }).hasPassword =
          (token.hasPassword as boolean | undefined) ?? true;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;

export default authConfig;
