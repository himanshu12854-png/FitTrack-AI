// Scheduled backup flush for Redis-buffered peer chat rooms (~every 1 minute).
// Calls /api/chat/flush secured with CHAT_FLUSH_SECRET.
export const config = {
  schedule: '* * * * *',
};

export default async function handler() {
  const baseUrl = process.env.URL || process.env.DEPLOY_PRIME_URL || 'http://localhost:3000';
  const secret = process.env.CHAT_FLUSH_SECRET || process.env.CRON_SECRET;

  if (!secret) {
    console.error('[chat-flush-cron] CHAT_FLUSH_SECRET is not configured');
    return new Response('Missing CHAT_FLUSH_SECRET', { status: 500 });
  }

  try {
    const res = await fetch(`${baseUrl}/api/chat/flush`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
      },
    });
    if (!res.ok) {
      console.error('[chat-flush-cron] flush endpoint returned:', res.status);
    }
    return new Response('OK', { status: res.status });
  } catch (err) {
    console.error('[chat-flush-cron] failed:', err);
    return new Response('Flush error', { status: 500 });
  }
}
