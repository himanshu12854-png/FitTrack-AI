import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-utils';
import { estimateMealNutrition } from '@/lib/calorie-estimator';

export const dynamic = 'force-dynamic';

const estimateMealSchema = z
  .object({
    description: z.string().trim().max(1000).optional(),
    imageBase64: z.string().max(8_000_000).optional(),
    imageMimeType: z
      .enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
      .optional(),
  })
  .refine((v) => Boolean(v.description || (v.imageBase64 && v.imageMimeType)), {
    message: 'Provide a meal description or upload a meal photo.',
  });

export async function POST(req: Request) {
  try {
    await requireAuth();
    const body = await req.json();

    const parsed = estimateMealSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 }
      );
    }

    const result = await estimateMealNutrition({
      description: parsed.data.description,
      imageBase64: parsed.data.imageBase64,
      imageMimeType: parsed.data.imageMimeType,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    console.error('[api/nutrition/estimate] POST error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to analyze meal nutrition' },
      { status: 500 }
    );
  }
}
