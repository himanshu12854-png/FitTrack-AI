import { NextResponse } from 'next/server';
import { requireAuth, hashPassword, verifyPassword } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { securityQuestionSchema } from '@/lib/validations';
import { normalizeSecurityAnswer } from '@/lib/password';

export const dynamic = 'force-dynamic';

/**
 * GET /api/user/security-question
 * Returns the logged-in user's security question (the question text only;
 * the answer is only stored as a bcrypt hash and is never returned).
 */
export async function GET() {
  try {
    const sessionUser = await requireAuth();
    await connectDB();

    const user = await User.findById(sessionUser.id)
      .select('securityQuestion')
      .lean();

    return NextResponse.json({
      success: true,
      data: {
        question: user?.securityQuestion ?? null,
      },
    });
  } catch (error) {
    if ((error as Error).message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load security question' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/user/security-question
 * Sets (or replaces) the custom security question and its bcrypt-hashed
 * answer. Replacing an existing question on an account that has a local
 * password requires that password, so a stolen session alone cannot
 * silently swap the recovery question.
 */
export async function PUT(req: Request) {
  try {
    const sessionUser = await requireAuth();

    const body = await req.json();
    const validated = securityQuestionSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { success: false, error: validated.error.issues[0].message },
        { status: 400 }
      );
    }

    const { question, answer, currentPassword } = validated.data;

    await connectDB();

    const user = await User.findById(sessionUser.id).select(
      'password securityQuestion securityAnswer'
    );
    if (!user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    if (user.securityQuestion && user.password) {
      if (!currentPassword) {
        return NextResponse.json(
          {
            success: false,
            error: 'Your current password is required to replace an existing security question.',
          },
          { status: 400 }
        );
      }
      const isMatch = await verifyPassword(currentPassword, user.password);
      if (!isMatch) {
        return NextResponse.json(
          { success: false, error: 'Current password is incorrect' },
          { status: 400 }
        );
      }
    }

    user.securityQuestion = question;
    user.securityAnswer = await hashPassword(normalizeSecurityAnswer(answer));
    await user.save();

    return NextResponse.json({
      success: true,
      message: 'Security question saved.',
      data: {
        question: user.securityQuestion,
      },
    });
  } catch (error) {
    if ((error as Error).message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to save security question' },
      { status: 500 }
    );
  }
}
