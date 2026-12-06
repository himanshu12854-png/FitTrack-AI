import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { securityQuestionLookupSchema } from '@/lib/validations';
import { checkRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function getClientKey(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

/**
 * POST /api/auth/security-question/lookup
 * Public: given an email or username, returns the account's security
 * question text (if one is set) so the forgot-password page can show it.
 *
 * The response shape is identical whether or not the account exists, so it
 * cannot be used to enumerate registered emails/usernames. Only accounts
 * that actually set a security question get `hasSecurityQuestion: true`.
 */
export async function POST(req: Request) {
  try {
    const rate = checkRateLimit(`sq-lookup:${getClientKey(req)}`, 20, 10 * 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please wait and try again.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const validated = securityQuestionLookupSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { success: false, error: validated.error.issues[0].message },
        { status: 400 }
      );
    }

    const identifier = validated.data.identifier.toLowerCase();
    await connectDB();

    const query = identifier.includes('@')
      ? { email: identifier }
      : { username: identifier };

    const user = await User.findOne(query)
      .select('securityQuestion')
      .lean();

    if (user?.securityQuestion) {
      return NextResponse.json({
        success: true,
        data: {
          hasSecurityQuestion: true,
          question: user.securityQuestion,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        hasSecurityQuestion: false,
        question: null,
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Something went wrong. Please try again.' },
      { status: 500 }
    );
  }
}
