import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-utils';
import { ensureNeonSchema, getNeonPool } from '@/lib/neon/postgres';
import { getNeonAuth } from '@/lib/auth/server';
import { callGatewayChatCompletion, listGatewayModels } from '@/lib/neon/ai-gateway';
import { getNeonStorage } from '@/lib/neon/storage';
import { invokeNeonFunction } from '@/lib/neon/functions';
import { sealActivityFeedQuery } from '@/lib/neon/realtime';

export const dynamic = 'force-dynamic';

/**
 * Exercises all 6 wired Neon services (Postgres, Auth, AI Gateway, Object Storage,
 * Functions, and Realtime) and reports live status for each.
 */
export async function GET() {
  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_NEON_VERIFY !== 'true') {
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  }

  try {
    await requireAdmin();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'Forbidden') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Admin access required' },
        { status: 403 }
      );
    }
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const results: Record<string, unknown> = {};

  // 1. Lakebase Postgres (unpooled schema + pooled query)
  try {
    await ensureNeonSchema();
    const pool = getNeonPool();
    const insertRes = await pool.query<{ id: number }>(
      'INSERT INTO neon_activity_events (source, detail) VALUES ($1, $2) RETURNING id',
      ['verify', 'End-to-end Neon verification check']
    );
    const selectRes = await pool.query('SELECT COUNT(*)::int AS count FROM neon_activity_events');
    results.postgres = {
      ok: true,
      insertedId: insertRes.rows[0]?.id,
      totalEvents: selectRes.rows[0]?.count,
    };
  } catch (err) {
    results.postgres = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 2. Neon Auth
  try {
    const neonAuth = getNeonAuth();
    const session = await neonAuth.getSession();
    results.auth = {
      ok: true,
      hasSession: Boolean(session?.data?.session),
      baseUrlConfigured: Boolean(process.env.NEON_AUTH_BASE_URL),
    };
  } catch (err) {
    results.auth = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 3. Neon AI Gateway
  try {
    const modelsStatus = await listGatewayModels();
    const chatTest = modelsStatus.ok
      ? await callGatewayChatCompletion({
          messages: [{ role: 'user', content: 'Reply with OK' }],
          maxTokens: 16,
        })
      : { ok: false, status: 403, unavailableReason: modelsStatus.unavailableReason, recoveryUrl: modelsStatus.recoveryUrl };
    results.aiGateway = {
      modelsStatus,
      chatTest,
    };
  } catch (err) {
    results.aiGateway = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 4. Neon Object Storage (uploads bucket)
  try {
    const storage = getNeonStorage('uploads');
    const key = `verify/health-${Date.now()}.txt`;
    const payload = 'FitTrack AI Neon Object Storage check';
    await storage.upload(key, payload, { contentType: 'text/plain' });
    const exists = await storage.exists(key);
    const presignedUrl = await storage.url(key, { expiresIn: 300 });
    const downloaded = await (await storage.download(key)).text();
    await storage.delete(key);
    results.objectStorage = {
      ok: exists && downloaded === payload && Boolean(presignedUrl),
      key,
      exists,
      contentMatched: downloaded === payload,
    };
  } catch (err) {
    results.objectStorage = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 5. Neon Functions (deployed hello function)
  try {
    const fnRes = await invokeNeonFunction('hello');
    results.functions = {
      ok: fnRes.status >= 200 && fnRes.status < 300,
      ...fnRes,
    };
  } catch (err) {
    results.functions = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 6. Neon Realtime (sealed live query over neon_activity_events)
  try {
    const sealed = await sealActivityFeedQuery(5);
    results.realtime = {
      ok: Boolean(sealed),
      realtimeUrlConfigured: Boolean(process.env.NEON_REALTIME_URL),
      sealedKeys: Object.keys(sealed as object),
    };
  } catch (err) {
    results.realtime = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  return NextResponse.json({
    branch: process.env.NEON_BRANCH,
    branchId: process.env.NEON_BRANCH_ID,
    results,
  });
}
