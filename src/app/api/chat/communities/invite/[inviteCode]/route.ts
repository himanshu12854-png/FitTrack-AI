import { NextResponse } from 'next/server';
import { getAuthSession } from '@/lib/auth-utils';
import { getCommunityByInviteCode } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ inviteCode: string }> }
) {
  try {
    const session = await getAuthSession();
    const { inviteCode } = await context.params;
    const preview = await getCommunityByInviteCode(inviteCode, session?.user?.id || null);

    if (!preview) {
      return NextResponse.json(
        { success: false, error: 'Invite link is invalid or disabled' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: preview });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to resolve invite link' },
      { status: 500 }
    );
  }
}
