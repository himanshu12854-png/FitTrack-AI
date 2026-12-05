import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { createCommunity, listCommunitiesForUser } from '@/lib/chat-social';

export const dynamic = 'force-dynamic';

const createCommunitySchema = z.object({
  name: z.string().trim().min(2, 'Community name must be at least 2 characters').max(60),
  description: z.string().trim().max(240).optional().default(''),
  tags: z.array(z.string().trim().max(32)).max(8).optional().default([]),
});

/**
 * GET /api/chat/communities
 * Lists joined and discoverable communities.
 */
export async function GET() {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const data = await listCommunitiesForUser(userId);
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/communities] GET error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load communities' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/chat/communities
 * Creates a new community and adds the creator as admin.
 */
export async function POST(req: Request) {
  try {
    const sessionUser = await requireAuth();
    const userId = sessionUser.id!;
    const body = await req.json();

    const parsed = createCommunitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const community = await createCommunity({
      name: parsed.data.name,
      description: parsed.data.description,
      createdBy: userId,
      tags: parsed.data.tags,
    });

    return NextResponse.json({ success: true, data: community }, { status: 201 });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/chat/communities] POST error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create community' },
      { status: 500 }
    );
  }
}
