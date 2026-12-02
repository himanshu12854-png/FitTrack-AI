import type { Types } from 'mongoose';
import WorkoutSession from '@/models/WorkoutSession';
import { getTodayDate, getDayName } from '@/lib/utils';
import type { IWorkoutDay } from '@/types';

/**
 * Syncs today's uncompleted workout session with a newly saved or applied workout plan
 * so edited or replaced exercises immediately appear in the live workout session.
 */
export async function syncTodayWorkoutSession(
  userId: string | undefined,
  workoutPlanId: Types.ObjectId | string,
  days: Pick<IWorkoutDay, 'dayName' | 'name' | 'isRestDay' | 'exercises'>[]
): Promise<void> {
  if (!userId) return;
  const todayStr = getTodayDate();
  const startOfDay = new Date(todayStr);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(todayStr);
  endOfDay.setUTCHours(23, 59, 59, 999);
  const todayName = getDayName(new Date(todayStr));

  const existingTodaySession = await WorkoutSession.findOne({
    userId,
    date: { $gte: startOfDay, $lte: endOfDay },
    isCompleted: false,
  });

  if (!existingTodaySession) return;

  const scheduledDay = days.find(
    (d) => d.dayName.toLowerCase() === todayName.toLowerCase()
  );

  if (!scheduledDay || scheduledDay.isRestDay) {
    await WorkoutSession.deleteOne({ _id: existingTodaySession._id });
    return;
  }

  existingTodaySession.workoutPlanId = workoutPlanId as any;
  existingTodaySession.dayName = scheduledDay.dayName;
  existingTodaySession.workoutName = scheduledDay.name;
  existingTodaySession.exercises = scheduledDay.exercises.map((ex) => ({
    exerciseName: ex.name,
    muscleGroup: ex.muscleGroup,
    isCompleted: false,
    sets: Array.from({ length: ex.sets || 3 }).map((_, i) => ({
      setNumber: i + 1,
      targetReps: ex.reps || '8-12',
      actualReps: undefined,
      weight: undefined,
      isCompleted: false,
    })),
  })) as any;
  await existingTodaySession.save();
}
