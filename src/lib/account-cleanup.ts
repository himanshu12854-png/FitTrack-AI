import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import UserFitnessProfile from '@/models/UserFitnessProfile';
import DietLog from '@/models/DietLog';
import WorkoutPlan from '@/models/WorkoutPlan';
import WorkoutSession from '@/models/WorkoutSession';
import ExerciseHistory from '@/models/ExerciseHistory';
import AIConversation from '@/models/AIConversation';
import { getNeonPool } from '@/lib/neon/postgres';
import { getRedisClient } from '@/lib/redis';
import { handleUserDeletedCommunities } from '@/lib/chat-social';

/**
 * Deletes a user and all associated data across MongoDB, Neon Postgres, and Redis.
 * Returns `false` if the user document did not exist.
 */
export async function deleteUserAndAllData(userId: string): Promise<boolean> {
  await connectDB();
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const existing = await User.exists({ _id: userObjectId });
  if (!existing) return false;

  // Communities: promote a successor where this user is the last admin so no
  // community is left admin-less (non-fatal if Postgres is unconfigured).
  try {
    await handleUserDeletedCommunities(userId);
  } catch (pgErr) {
    console.error('[account-cleanup] community succession error:', pgErr);
  }

  await Promise.all([
    DietLog.deleteMany({ userId: userObjectId }),
    WorkoutPlan.deleteMany({ userId: userObjectId }),
    WorkoutSession.deleteMany({ userId: userObjectId }),
    ExerciseHistory.deleteMany({ userId: userObjectId }),
    AIConversation.deleteMany({ userId: userObjectId }),
    UserFitnessProfile.deleteMany({ userId: userObjectId }),
    User.deleteOne({ _id: userObjectId }),
  ]);

  // Clean up Neon Postgres chat records (non-fatal if Postgres is unconfigured)
  try {
    const pool = getNeonPool();
    await pool.query(`DELETE FROM peer_chat_messages WHERE sender_id = $1`, [userId]);
    await pool.query(`DELETE FROM peer_chat_reads WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM peer_chat_rooms WHERE user_a = $1 OR user_b = $1`, [userId]);
    await pool.query(`DELETE FROM blocked_users WHERE blocker_id = $1 OR blocked_id = $1`, [userId]);
    await pool.query(`DELETE FROM chat_community_members WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM chat_community_join_requests WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM chat_community_notifications WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM chat_community_messages WHERE sender_id = $1`, [userId]);
  } catch (pgErr) {
    console.error('[account-cleanup] Postgres cleanup error:', pgErr);
  }

  // Invalidate cached peer-exists flag in Redis
  const redis = getRedisClient();
  if (redis) {
    await redis.del(`peer:user:exists:${userId}`).catch(() => {});
  }

  return true;
}
