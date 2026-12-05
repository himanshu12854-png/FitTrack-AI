/**
 * One-time cleanup script to remove any existing web-app superadmin rows from
 * `chat_community_members` so superadmin access is strictly role-based and never
 * stored as a visible member record.
 *
 * Usage:
 *   npx tsx scripts/cleanup-superadmin-members.ts
 *   (or with Node 22+: node --env-file=.env.local scripts/cleanup-superadmin-members.ts)
 */
import { cleanupSuperadminMemberships } from '../src/lib/chat-social';

async function main() {
  const removed = await cleanupSuperadminMemberships();
  console.log(`Removed ${removed} superadmin membership record(s) from chat_community_members.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
