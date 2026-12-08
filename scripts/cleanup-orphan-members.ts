/**
 * One-time cleanup script to remove orphaned community rows from
 * `chat_community_members`, `chat_community_join_requests`, and
 * `chat_community_notifications` — rows whose `user_id` no longer matches a
 * MongoDB user (e.g. from deleted accounts). Communities whose only admin was
 * an orphan get a successor promoted first (the community creator when still
 * a member, otherwise the oldest remaining member).
 *
 * Usage:
 *   npx tsx scripts/cleanup-orphan-members.ts
 *   (or with Node 22+: node --env-file=.env.local --experimental-strip-types scripts/cleanup-orphan-members.ts)
 */
import { cleanupOrphanCommunityMembers } from '../src/lib/chat-social';

async function main() {
  const result = await cleanupOrphanCommunityMembers();
  console.log(
    `Removed ${result.removedMembers} orphan membership(s), ` +
      `${result.removedJoinRequests} orphan join request(s), and ` +
      `${result.removedNotifications} orphan notification(s).`
  );
  for (const promoted of result.promotedAdmins) {
    console.log(
      `Promoted ${promoted.name} (${promoted.userId}) to admin of community ${promoted.communityId}.`
    );
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
