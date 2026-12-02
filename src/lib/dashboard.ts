import { connectDB } from '@/lib/db';
import User from '@/models/User';
import UserFitnessProfile from '@/models/UserFitnessProfile';
import DietLog from '@/models/DietLog';
import WorkoutPlan from '@/models/WorkoutPlan';
import WorkoutSession from '@/models/WorkoutSession';
import { getTodayDate, getWeekStart, getDayName } from '@/lib/utils';

export interface DashboardActivity {
  id: string;
  type: 'diet' | 'workout';
  title: string;
  subtitle: string;
  date: string;
}

/**
 * Summary data for the dashboard. Used by the server page directly and by
 * the /api/dashboard route. Queries run in two parallel rounds, which keeps
 * database round trips to a minimum.
 */
export async function getDashboardSummary(userId: string) {
  await connectDB();

  const todayDate = new Date();
  const dayOfWeek = getDayName(todayDate);
  const weekStart = getWeekStart(todayDate);

  // Round 1: everything that does not depend on the user's timezone.
  const [user, profile, activePlan, weeklyCompletedCount] = await Promise.all([
    User.findById(userId).select('name email').lean(),
    UserFitnessProfile.findOne({ userId })
      .select('timezone dailyCalorieTarget proteinTarget carbsTarget fatsTarget fitnessGoal isOnboarded age height weight')
      .lean(),
    WorkoutPlan.findOne({ userId, isActive: true })
      .select('name days.dayName days.name days.isRestDay')
      .lean(),
    WorkoutSession.countDocuments({ userId, weekStart, isCompleted: true }),
  ]);

  // Round 2: "today" depends on the user's timezone from the profile.
  const timezone = profile?.timezone || 'UTC';
  const todayStr = getTodayDate(timezone);

  const startOfDay = new Date(todayStr);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(todayStr);
  endOfDay.setUTCHours(23, 59, 59, 999);

  const [todayDietDoc, todaySession] = await Promise.all([
    DietLog.findOne({ userId, date: todayStr })
      .select('totalCalories totalProtein totalCarbs totalFats')
      .lean(),
    WorkoutSession.findOne({
      userId,
      date: { $gte: startOfDay, $lte: endOfDay },
    })
      .select('workoutName isCompleted')
      .lean(),
  ]);

  const todayDiet = todayDietDoc || {
    totalCalories: 0,
    totalProtein: 0,
    totalCarbs: 0,
    totalFats: 0,
  };

  let todayScheduledWorkout: any = null;
  if (activePlan) {
    const scheduledDay = activePlan.days.find(
      (d: any) => d.dayName.toLowerCase() === dayOfWeek.toLowerCase()
    );
    if (scheduledDay) {
      todayScheduledWorkout = scheduledDay;
    }
  }

  const weeklyTargetCount = activePlan
    ? activePlan.days.filter((d: any) => !d.isRestDay).length
    : 4;

  const calorieTarget = profile?.dailyCalorieTarget || 2000;
  const consumedCalories = todayDiet.totalCalories || 0;
  const remainingCalories = Math.max(0, calorieTarget - consumedCalories);
  const isOnboarded =
    profile?.isOnboarded === true ||
    (profile?.isOnboarded !== false &&
      Boolean(profile?.age && profile?.height && profile?.weight));

  return {
    user: {
      name: user?.name || 'Athlete',
      email: user?.email || '',
    },
    isOnboarded,
    fitnessGoal: profile?.fitnessGoal || 'build_muscle',
    calories: {
      consumed: consumedCalories,
      target: calorieTarget,
      remaining: remainingCalories,
    },
    macros: {
      protein: {
        consumed: todayDiet.totalProtein || 0,
        target: profile?.proteinTarget || 150,
      },
      carbs: {
        consumed: todayDiet.totalCarbs || 0,
        target: profile?.carbsTarget || 250,
      },
      fats: {
        consumed: todayDiet.totalFats || 0,
        target: profile?.fatsTarget || 65,
      },
    },
    workout: {
      todayWorkout:
        todaySession?.workoutName ||
        todayScheduledWorkout?.name ||
        (todayScheduledWorkout?.isRestDay ? 'Rest Day' : 'No Scheduled Routine'),
      isRestDay: todayScheduledWorkout?.isRestDay || false,
      isCompleted: todaySession?.isCompleted || false,
      dayOfWeek,
      weeklyCompleted: weeklyCompletedCount,
      weeklyTarget: weeklyTargetCount,
      activePlanName: activePlan?.name || null,
    },
  };
}

/** Recent diet history and activity. Loaded lazily on the client. */
export async function getDashboardDetails(userId: string) {
  await connectDB();

  const [recentDietHistory, recentSessions] = await Promise.all([
    DietLog.find({ userId })
      .select('date totalCalories totalProtein totalCarbs totalFats')
      .sort({ date: -1 })
      .limit(7)
      .lean(),
    WorkoutSession.find({ userId, isCompleted: true })
      .select('workoutName date exercises.exerciseName')
      .sort({ date: -1 })
      .limit(3)
      .lean(),
  ]);

  const recentActivity: DashboardActivity[] = [];

  recentSessions.forEach((s: any) => {
    recentActivity.push({
      id: s._id.toString(),
      type: 'workout',
      title: `Completed ${s.workoutName}`,
      subtitle: `${s.exercises?.length || 0} exercises completed`,
      date: new Date(s.date).toISOString().split('T')[0],
    });
  });

  recentDietHistory
    .filter((d: any) => d.totalCalories > 0)
    .slice(0, 3)
    .forEach((d: any) => {
      recentActivity.push({
        id: d._id.toString(),
        type: 'diet',
        title: `Logged ${d.totalCalories} kcal`,
        subtitle: `P: ${d.totalProtein}g | C: ${d.totalCarbs}g | F: ${d.totalFats}g`,
        date: d.date,
      });
    });

  recentActivity.sort((a, b) => (b.date > a.date ? 1 : -1));

  return {
    recentDietHistory: recentDietHistory.reverse(),
    recentActivity: recentActivity.slice(0, 5),
  };
}
