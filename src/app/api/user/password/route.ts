import { NextResponse } from 'next/server';
import { requireAuth, hashPassword } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { setPasswordSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

/**
 * GET /api/user/password
 * Reports whether the logged-in user has a local (email/password) login.
 * Google-only accounts are created without one.
 */
export async function GET() {
  try {
    const sessionUser = await requireAuth();
    await connectDB();

    const user = await User.findById(sessionUser.id).select('password').lean();

    return NextResponse.json({
      success: true,
      data: {
        hasPassword: Boolean(user?.password),
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to check password status' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/user/password
 * Sets the initial password for an account that has none (Google sign-up
 * users), so they can also log in with email/password. Accounts that already
 * have a password must change it via Settings (which requires the current
 * password), so this route refuses to overwrite an existing one.
 */
export async function POST(req: Request) {
  try {
    const sessionUser = await requireAuth();

    const body = await req.json();
    const validated = setPasswordSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { success: false, error: validated.error.issues[0].message },
        { status: 400 }
      );
    }

    await connectDB();

    const user = await User.findById(sessionUser.id).select('password');
    if (!user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    if (user.password) {
      return NextResponse.json(
        {
          success: false,
          error:
            'A password is already set for this account. To change it, use Settings and provide your current password.',
        },
        { status: 409 }
      );
    }

    user.password = await hashPassword(validated.data.password);
    await user.save();

    return NextResponse.json({
      success: true,
      message: 'Password set successfully. You can now also sign in with your email and password.',
      data: {
        hasPassword: true,
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to set password' },
      { status: 500 }
    );
  }
}
