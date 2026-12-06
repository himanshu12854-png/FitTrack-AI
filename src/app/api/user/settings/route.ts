import { NextResponse } from 'next/server';
import { requireAuth, hashPassword, verifyPassword } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import UserFitnessProfile from '@/models/UserFitnessProfile';
import { z } from 'zod';
import { unitPreferencesSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

const updateSettingsSchema = z.object({
  name: z.string().min(2).max(50).optional(),
  timezone: z.string().optional(),
  unitPreferences: unitPreferencesSchema.optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/).optional(),
});

export async function PUT(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const body = await req.json();

    const validated = updateSettingsSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json({ success: false, error: validated.error.issues[0].message }, { status: 400 });
    }

    const { name, timezone, unitPreferences, currentPassword, newPassword } = validated.data;

    await connectDB();

    const user = await User.findById(sessionUser.id);
    if (!user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    if (name) {
      user.name = name.trim();
    }

    // Password change / initial password set
    if (newPassword) {
      // Accounts created via Google sign-in have no password yet; they may
      // set an initial one without providing a current password. Accounts
      // that already have one must verify it before changing it.
      if (user.password) {
        if (!currentPassword) {
          return NextResponse.json(
            { success: false, error: 'Current password is required to change password' },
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
      user.password = await hashPassword(newPassword);
    }

    await user.save();

    const profileUpdates: Record<string, unknown> = {};
    if (timezone) {
      profileUpdates.timezone = timezone;
    }
    if (unitPreferences) {
      profileUpdates.unitPreferences = unitPreferences;
    }
    if (Object.keys(profileUpdates).length > 0) {
      await UserFitnessProfile.updateOne(
        { userId: user._id },
        { $set: profileUpdates },
        { upsert: true }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Settings updated successfully',
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to update settings' }, { status: 500 });
  }
}
