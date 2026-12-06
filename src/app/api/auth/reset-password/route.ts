import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { hashPassword, verifyPassword, normalizeSecurityAnswer } from '@/lib/password';
import { resetPasswordSchema } from '@/lib/validations';
import { checkRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function getClientKey(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

/**
 * POST /api/auth/reset-password
 * Public: verifies the account's security-question answer and sets a new
 * bcrypt-hashed password. Works for email/password users, Google users who
 * already created a password, and Google users who never had one (their
 * first password gets set here).
 *
 * Rate limited per IP and per identifier. Returns the same generic error
 * whether the account is missing, has no security question, or the answer
 * is wrong, so the endpoint can't be used to enumerate accounts.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const validated = resetPasswordSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { success: false, error: validated.error.issues[0].message },
        { status: 400 }
      );
    }

    const { identifier, answer, password } = validated.data;
    const normalizedIdentifier = identifier.toLowerCase();

    const rate = checkRateLimit(
      `sq-reset:${getClientKey(req)}:${normalizedIdentifier}`,
      5,
      15 * 60_000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many reset attempts. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minute(s).`,
        },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    await connectDB();

    const query = normalizedIdentifier.includes('@')
      ? { email: normalizedIdentifier }
      : { username: normalizedIdentifier };

    const user = await User.findOne(query).select('password securityQuestion securityAnswer');

    const genericFailure = () =>
      NextResponse.json(
        {
          success: false,
          error:
            'Password reset is not available for this account. No security question has been set up, or the answer was incorrect.',
        },
        { status: 400 }
      );

    // Missing account, no security question, or no stored answer: same
    // generic response.
    if (!user || !user.securityQuestion || !user.securityAnswer) {
      return genericFailure();
    }

    const isMatch = await verifyPassword(
      normalizeSecurityAnswer(answer),
      user.securityAnswer
    );
    if (!isMatch) {
      return genericFailure();
    }

    user.password = await hashPassword(password);
    await user.save();

    return NextResponse.json({
      success: true,
      message: 'Password updated successfully. You can now sign in with your new password.',
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Something went wrong. Please try again.' },
      { status: 500 }
    );
  }
}
