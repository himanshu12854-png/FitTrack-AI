import { NextRequest } from 'next/server';
import { getNeonAuth } from '@/lib/auth/server';

export async function GET(
  request: NextRequest,
  context: { params: Promise<Record<string, string | string[]>> }
) {
  const { GET: neonGet } = getNeonAuth().handler();
  return neonGet(request, {
    params: Promise.resolve({
      ...(await context.params),
      path: ['get-session'],
    }),
  });
}
