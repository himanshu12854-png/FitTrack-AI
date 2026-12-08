import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import UserFitnessProfile from '@/models/UserFitnessProfile';
import { hashPassword, normalizeSecurityAnswer } from '@/lib/password';
import { registerSchemaWithSecurity } from '@/lib/validations';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function POST(req: Request) {
  try {
    const rate = await checkRateLimit(`register:${getClientIp(req)}`, 5, 60 * 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many registration attempts. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minute(s).`,
        },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const validatedData = registerSchemaWithSecurity.safeParse(body);

    if (!validatedData.success) {
      return NextResponse.json(
        { success: false, error: validatedData.error.issues[0].message },
        { status: 400 }
      );
    }

    const { name, username, email, password, securityQuestion, securityAnswer } =
      validatedData.data;

    await connectDB();

    const normalizedEmail = email.toLowerCase().trim();
    const normalizedUsername = username.toLowerCase().trim();

    const [existingEmail, existingUsername] = await Promise.all([
      User.findOne({ email: normalizedEmail }),
      User.findOne({ username: normalizedUsername }),
    ]);

    if (existingEmail) {
      return NextResponse.json(
        { success: false, error: 'An account with this email already exists' },
        { status: 409 }
      );
    }

    if (existingUsername) {
      return NextResponse.json(
        { success: false, error: 'This username is already taken' },
        { status: 409 }
      );
    }

    const hashedPassword = await hashPassword(password);

    const newUser = await User.create({
      name: name.trim(),
      username: normalizedUsername,
      email: normalizedEmail,
      password: hashedPassword,
      // Optional recovery question chosen at sign-up
      ...(securityQuestion && securityAnswer
        ? {
            securityQuestion,
            securityAnswer: await hashPassword(
              normalizeSecurityAnswer(securityAnswer)
            ),
          }
        : {}),
    });

    // Initialize default fitness profile
    await UserFitnessProfile.create({
      userId: newUser._id,
      dailyCalorieTarget: 2000,
      proteinTarget: 150,
      carbsTarget: 250,
      fatsTarget: 65,
      fitnessGoal: 'build_muscle',
      activityLevel: 'moderate',
      timezone: 'UTC',
      isOnboarded: false,
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Account created successfully',
        user: {
          id: newUser._id.toString(),
          name: newUser.name,
          username: newUser.username,
          email: newUser.email,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof Error &&
      /Mongo|database|server selection|connection/i.test(error.message)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'Database connection is unavailable. Please try again shortly.',
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
