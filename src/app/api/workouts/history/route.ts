import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import WorkoutSession from '@/models/WorkoutSession';
import WorkoutPlan from '@/models/WorkoutPlan';
import ExerciseHistory from '@/models/ExerciseHistory';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(req.url);
    const exerciseParam = searchParams.get('exercise')?.trim() || '';
    const limit = Math.min(30, Math.max(1, parseInt(searchParams.get('limit') || '10', 10) || 10));
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const skip = (page - 1) * limit;

    await connectDB();

    const userObjectId = new mongoose.Types.ObjectId(user.id);

    const [recentSessionsRaw, allCompletedSessions, prs, loggedExercises, activePlan, recentAnySessions] = await Promise.all([
      // 1. Recent completed workout sessions (paginated + projected)
      WorkoutSession.find({
        userId: user.id,
        isCompleted: true,
      })
        .select('workoutName dayName date duration caloriesBurned isCompleted exercises')
        .sort({ date: -1 })
        .skip(skip)
        .limit(limit + 1)
        .lean(),

      // 2. Chronological completed sessions for the whole-session progress graph
      WorkoutSession.find({
        userId: user.id,
        isCompleted: true,
      })
        .select('workoutName dayName date duration caloriesBurned exercises')
        .sort({ date: 1 })
        .limit(60)
        .lean(),

      // 3. Personal records summary
      ExerciseHistory.aggregate([
        { $match: { userId: userObjectId } },
        { $sort: { bestWeight: -1 } },
        {
          $group: {
            _id: '$exerciseName',
            maxWeight: { $max: '$bestWeight' },
            date: { $first: '$date' },
            bestReps: { $first: '$bestReps' },
          },
        },
        { $sort: { maxWeight: -1 } },
        { $limit: 15 },
      ]),

      // 4. All distinct logged exercise names for the exercise selector
      ExerciseHistory.distinct('exerciseName', { userId: user.id }),

      // 5. Active workout split exercises so newly added/edited split exercises appear immediately
      WorkoutPlan.findOne({ userId: user.id, isActive: true })
        .select('days.isRestDay days.exercises.name')
        .lean(),

      // 6. Recent workout sessions (including in-progress) for any newly added/renamed exercises
      WorkoutSession.find({ userId: user.id })
        .select('exercises.exerciseName')
        .sort({ date: -1 })
        .limit(20)
        .lean(),
    ]);

    const exerciseMap = new Map<string, string>();
    const registerExercise = (raw?: string | null) => {
      const trimmed = typeof raw === 'string' ? raw.trim() : '';
      if (!trimmed) return;
      const key = trimmed.toLocaleLowerCase();
      if (!exerciseMap.has(key)) {
        exerciseMap.set(key, trimmed);
      }
    };

    // Prioritize active split & recent session casing first, then historical logs
    for (const day of activePlan?.days || []) {
      if (day.isRestDay) continue;
      for (const ex of day.exercises || []) {
        registerExercise(ex.name);
      }
    }
    for (const session of recentAnySessions || []) {
      for (const ex of session.exercises || []) {
        registerExercise(ex.exerciseName);
      }
    }
    for (const name of loggedExercises || []) {
      registerExercise(name);
    }

    const sortedExercises = [...exerciseMap.values()].sort((a, b) => a.localeCompare(b));
    const matchedExercise = exerciseParam
      ? exerciseMap.get(exerciseParam.toLocaleLowerCase())
      : undefined;
    const targetExercise = matchedExercise || sortedExercises[0] || exerciseParam;

    const progressionData = targetExercise
      ? await ExerciseHistory.find({
          userId: user.id,
          exerciseName: {
            $regex: new RegExp(`^${targetExercise.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
          },
        })
          .select('date bestWeight totalVolume totalSets')
          .sort({ date: 1 })
          .limit(30)
          .lean()
      : [];

    const sessionProgression = allCompletedSessions.map((s: any) => {
      let totalVolume = 0;
      let completedSets = 0;
      let completedExercises = 0;
      const totalExercises = Array.isArray(s.exercises) ? s.exercises.length : 0;

      for (const ex of s.exercises || []) {
        const doneSets = (ex.sets || []).filter((st: any) => st.isCompleted);
        if (doneSets.length > 0) completedExercises += 1;
        for (const st of doneSets) {
          completedSets += 1;
          totalVolume += (st.weight || 0) * (st.actualReps || 0);
        }
      }

      return {
        date: s.date,
        workoutName: s.workoutName,
        dayName: s.dayName,
        totalVolume: Math.round(totalVolume),
        completedSets,
        completedExercises,
        totalExercises,
        caloriesBurned: s.caloriesBurned || 0,
        duration: s.duration || 0,
      };
    });

    const hasMore = recentSessionsRaw.length > limit;
    const recentSessions = (hasMore ? recentSessionsRaw.slice(0, limit) : recentSessionsRaw).map(
      (s: any) => ({
        _id: s._id,
        workoutName: s.workoutName,
        dayName: s.dayName,
        date: s.date,
        duration: s.duration,
        caloriesBurned: s.caloriesBurned,
        isCompleted: s.isCompleted,
        exerciseCount: Array.isArray(s.exercises) ? s.exercises.length : 0,
      })
    );

    return NextResponse.json({
      success: true,
      data: {
        recentSessions,
        personalRecords: prs,
        progressionData,
        sessionProgression,
        availableExercises: sortedExercises,
        activeExercise: targetExercise,
        pagination: {
          page,
          limit,
          hasMore,
        },
      },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to fetch history' }, { status: 500 });
  }
}
