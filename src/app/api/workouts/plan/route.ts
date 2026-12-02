import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import WorkoutPlan from '@/models/WorkoutPlan';
import WorkoutSession from '@/models/WorkoutSession';
import { getTodayDate, getDayName } from '@/lib/utils';
import { workoutPlanSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

// GET: Fetch active workout plan
export async function GET() {
  try {
    const user = await requireAuth();
    await connectDB();

    const plan = await WorkoutPlan.findOne({
      userId: user.id,
      isActive: true,
    })
      .sort({ updatedAt: -1 })
      .lean();

    return NextResponse.json({
      success: true,
      data: plan,
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to fetch workout plan' }, { status: 500 });
  }
}

// POST: Create or replace active workout plan
export async function POST(req: Request) {
  try {
    const user = await requireAuth();
    const body = await req.json();

    const validated = workoutPlanSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json({ success: false, error: validated.error.issues[0].message }, { status: 400 });
    }

    await connectDB();

    // Deactivate existing active plans
    await WorkoutPlan.updateMany(
      { userId: user.id, isActive: true },
      { $set: { isActive: false } }
    );

    const newPlan = await WorkoutPlan.create({
      userId: user.id,
      name: validated.data.name,
      description: validated.data.description,
      days: validated.data.days,
      isActive: true,
      createdBy: validated.data.createdBy || 'user',
    });

    // Sync today's uncompleted workout session (if one was already initialized)
    // so edited exercises immediately appear in the workout session.
    const todayStr = getTodayDate();
    const startOfDay = new Date(todayStr);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date(todayStr);
    endOfDay.setUTCHours(23, 59, 59, 999);
    const todayName = getDayName(new Date(todayStr));

    const existingTodaySession = await WorkoutSession.findOne({
      userId: user.id,
      date: { $gte: startOfDay, $lte: endOfDay },
      isCompleted: false,
    });

    if (existingTodaySession) {
      const scheduledDay = validated.data.days.find(
        (d) => d.dayName.toLowerCase() === todayName.toLowerCase()
      );
      if (!scheduledDay || scheduledDay.isRestDay) {
        await WorkoutSession.deleteOne({ _id: existingTodaySession._id });
      } else {
        existingTodaySession.workoutPlanId = newPlan._id;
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
    }

    return NextResponse.json({
      success: true,
      message: 'Workout plan saved successfully',
      data: newPlan,
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to save workout plan' }, { status: 500 });
  }
}
