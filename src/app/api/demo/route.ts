import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { requireAuth } from '@/lib/auth-utils';
import { connectDB } from '@/lib/db';
import DietLog from '@/models/DietLog';
import WorkoutSession from '@/models/WorkoutSession';
import ExerciseHistory from '@/models/ExerciseHistory';
import { calculateDailyDietTotals } from '@/lib/nutrition';
import { ensureChatSchema, getNeonPool } from '@/lib/neon/postgres';

export const dynamic = 'force-dynamic';

const DEMO_MARKER = '[DEMO_SEED]';
const DEMO_COMMUNITY_ID = 'demo-fittrack-community';

function dateOffsetYmd(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateOffsetObj(daysAgo: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(18, 0, 0, 0);
  return d;
}

async function seedDemoCommunity(userId: string, userName: string) {
  try {
    await ensureChatSchema();
    const pool = getNeonPool();
    const nowIso = new Date().toISOString();

    await pool.query(
      `INSERT INTO chat_communities (id, name, description, created_by, last_message_at, created_at)
       VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [
        DEMO_COMMUNITY_ID,
        'FitTrack Athletes',
        'Daily workout check-ins, PRs, and nutrition tips.',
        userId,
        nowIso,
      ]
    );

    await pool.query(
      `INSERT INTO chat_community_members (community_id, user_id, role, joined_at)
       VALUES ($1, $2, 'member', $3::timestamptz)
       ON CONFLICT (community_id, user_id) DO NOTHING`,
      [DEMO_COMMUNITY_ID, userId, nowIso]
    );

    const existingMsgs = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM chat_community_messages WHERE community_id = $1`,
      [DEMO_COMMUNITY_ID]
    );

    if ((existingMsgs.rows[0]?.cnt || 0) === 0) {
      const sampleMessages = [
        {
          id: 'demo-msg-1',
          senderId: 'demo-coach-alex',
          senderName: 'Alex Rivera',
          senderUsername: 'alex_lifts',
          content: 'Anyone training legs today? Starting with Back Squat 4x6!',
          minutesAgo: 45,
        },
        {
          id: 'demo-msg-2',
          senderId: 'demo-priya',
          senderName: 'Priya Sharma',
          senderUsername: 'priya_fit',
          content: 'Just finished Push day — Incline Dumbbell Press felt super strong today.',
          minutesAgo: 22,
        },
        {
          id: 'demo-msg-3',
          senderId: userId,
          senderName: userName,
          senderUsername: '',
          content: 'Hitting Lat Pulldown + Deadlift PRs this week!',
          minutesAgo: 5,
        },
      ];

      for (const m of sampleMessages) {
        const ts = new Date(Date.now() - m.minutesAgo * 60 * 1000).toISOString();
        await pool.query(
          `INSERT INTO chat_community_messages (id, community_id, sender_id, sender_name, sender_username, content, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
           ON CONFLICT (id) DO NOTHING`,
          [m.id, DEMO_COMMUNITY_ID, m.senderId, m.senderName, m.senderUsername, m.content, ts]
        );
      }
    }
  } catch {
    // Non-fatal if Postgres is not configured
  }
}

export async function GET() {
  try {
    const user = await requireAuth();
    await connectDB();
    const userObjectId = new mongoose.Types.ObjectId(user.id!);

    const [demoDiet, demoSession] = await Promise.all([
      DietLog.exists({ userId: userObjectId, notes: DEMO_MARKER }),
      WorkoutSession.exists({ userId: userObjectId, notes: DEMO_MARKER }),
    ]);

    return NextResponse.json({
      success: true,
      data: { isDemoSeeded: Boolean(demoDiet || demoSession) },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to check demo status' }, { status: 500 });
  }
}

export async function POST() {
  try {
    const user = await requireAuth();
    await connectDB();
    const userObjectId = new mongoose.Types.ObjectId(user.id!);

    const alreadySeeded =
      (await WorkoutSession.exists({ userId: userObjectId, notes: DEMO_MARKER })) ||
      (await DietLog.exists({ userId: userObjectId, notes: DEMO_MARKER }));

    if (alreadySeeded) {
      return NextResponse.json({
        success: true,
        data: { alreadySeeded: true, isDemoSeeded: true },
      });
    }

    // 1. Seed 5 days of realistic meals & calorie totals
    const dietDays = [
      {
        daysAgo: 0,
        meals: {
          breakfast: [
            {
              name: 'Paneer Bhurji & 2 Whole Wheat Roti',
              calories: 460,
              protein: 24,
              carbs: 44,
              fats: 19,
              servingSize: '1 plate',
              servingQuantity: 1,
              micronutrients: { fiber_g: 6, iron_mg: 3.1, calcium_mg: 260 },
              nutrientSource: 'Built-in Nutrition DB' as const,
            },
          ],
          lunch: [
            {
              name: 'Grilled Chicken Breast & Basmati Rice',
              calories: 560,
              protein: 45,
              carbs: 58,
              fats: 12,
              servingSize: '1 bowl',
              servingQuantity: 1,
              micronutrients: { fiber_g: 3.5, iron_mg: 2.2, calcium_mg: 40 },
              nutrientSource: 'Built-in Nutrition DB' as const,
            },
          ],
          dinner: [
            {
              name: 'Dal Tadka & 2 Phulka Roti',
              calories: 420,
              protein: 18,
              carbs: 62,
              fats: 10,
              servingSize: '1 meal',
              servingQuantity: 1,
              micronutrients: { fiber_g: 8.5, iron_mg: 4.0, calcium_mg: 70 },
              nutrientSource: 'Built-in Nutrition DB' as const,
            },
          ],
          snacks: [
            {
              name: 'Greek Yogurt with Almonds',
              calories: 210,
              protein: 18,
              carbs: 10,
              fats: 11,
              servingSize: '1 cup',
              servingQuantity: 1,
              micronutrients: { fiber_g: 2.0, iron_mg: 0.8, calcium_mg: 210 },
              nutrientSource: 'Built-in Nutrition DB' as const,
            },
          ],
        },
      },
      {
        daysAgo: 1,
        meals: {
          breakfast: [
            { name: 'Masala Oats & 2 Boiled Eggs', calories: 380, protein: 21, carbs: 42, fats: 13, servingSize: '1 bowl', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const },
          ],
          lunch: [
            { name: 'Rajma Chawal Bowl', calories: 540, protein: 20, carbs: 84, fats: 11, servingSize: '1 bowl', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const },
          ],
          dinner: [
            { name: 'Palak Paneer & 2 Roti', calories: 490, protein: 23, carbs: 44, fats: 22, servingSize: '1 plate', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const },
          ],
          snacks: [
            { name: 'Whey Protein Shake & Banana', calories: 230, protein: 25, carbs: 28, fats: 2, servingSize: '1 shake', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const },
          ],
        },
      },
      {
        daysAgo: 2,
        meals: {
          breakfast: [{ name: '3 Idli with Sambar', calories: 340, protein: 12, carbs: 60, fats: 5, servingSize: '3 pcs', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
          lunch: [{ name: 'Tandoori Chicken & Quinoa Salad', calories: 520, protein: 46, carbs: 38, fats: 16, servingSize: '1 plate', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
          dinner: [{ name: 'Moong Dal Khichdi & Curd', calories: 450, protein: 18, carbs: 68, fats: 10, servingSize: '1 bowl', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
          snacks: [{ name: 'Roasted Makhana', calories: 140, protein: 4, carbs: 22, fats: 4, servingSize: '1 cup', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
        },
      },
      {
        daysAgo: 3,
        meals: {
          breakfast: [{ name: 'Poha with Peanuts', calories: 320, protein: 9, carbs: 50, fats: 9, servingSize: '1 bowl', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
          lunch: [{ name: 'Chole & 2 Whole Wheat Roti', calories: 530, protein: 19, carbs: 78, fats: 14, servingSize: '1 plate', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
          dinner: [{ name: 'Grilled Salmon & Steamed Veggies', calories: 480, protein: 38, carbs: 18, fats: 26, servingSize: '1 plate', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
          snacks: [{ name: 'Apple & Peanut Butter', calories: 210, protein: 5, carbs: 26, fats: 10, servingSize: '1 serving', servingQuantity: 1, nutrientSource: 'Built-in Nutrition DB' as const }],
        },
      },
    ];

    for (const d of dietDays) {
      const dateStr = dateOffsetYmd(d.daysAgo);
      const existing = await DietLog.findOne({ userId: userObjectId, date: dateStr });
      if (!existing) {
        const totals = calculateDailyDietTotals(d.meals);
        await DietLog.create({
          userId: userObjectId,
          date: dateStr,
          meals: d.meals,
          totalCalories: totals.totalCalories,
          totalProtein: totals.totalProtein,
          totalCarbs: totals.totalCarbs,
          totalFats: totals.totalFats,
          totalMicronutrients: totals.totalMicronutrients,
          notes: DEMO_MARKER,
        });
      }
    }

    // 2. Seed 5 workout sessions over the past 14 days
    const sessions = [
      {
        daysAgo: 12,
        dayName: 'Monday',
        workoutName: 'Upper Body Push',
        duration: 52,
        caloriesBurned: 340,
        exercises: [
          {
            exerciseName: 'Bench Press',
            muscleGroup: 'Chest',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '8', actualReps: 8, weight: 75, isCompleted: true },
              { setNumber: 2, targetReps: '8', actualReps: 8, weight: 80, isCompleted: true },
              { setNumber: 3, targetReps: '6', actualReps: 6, weight: 82.5, isCompleted: true },
            ],
          },
          {
            exerciseName: 'Incline Dumbbell Press',
            muscleGroup: 'Chest',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '10', actualReps: 10, weight: 26, isCompleted: true },
              { setNumber: 2, targetReps: '10', actualReps: 10, weight: 28, isCompleted: true },
            ],
          },
        ],
      },
      {
        daysAgo: 9,
        dayName: 'Thursday',
        workoutName: 'Pull & Back',
        duration: 48,
        caloriesBurned: 310,
        exercises: [
          {
            exerciseName: 'Deadlift',
            muscleGroup: 'Back',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '5', actualReps: 5, weight: 120, isCompleted: true },
              { setNumber: 2, targetReps: '5', actualReps: 5, weight: 130, isCompleted: true },
            ],
          },
          {
            exerciseName: 'Lat Pulldown',
            muscleGroup: 'Back',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '10', actualReps: 10, weight: 55, isCompleted: true },
              { setNumber: 2, targetReps: '10', actualReps: 10, weight: 60, isCompleted: true },
            ],
          },
        ],
      },
      {
        daysAgo: 6,
        dayName: 'Sunday',
        workoutName: 'Lower Body Strength',
        duration: 55,
        caloriesBurned: 390,
        exercises: [
          {
            exerciseName: 'Squat',
            muscleGroup: 'Legs',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '6', actualReps: 6, weight: 100, isCompleted: true },
              { setNumber: 2, targetReps: '6', actualReps: 6, weight: 110, isCompleted: true },
              { setNumber: 3, targetReps: '5', actualReps: 5, weight: 115, isCompleted: true },
            ],
          },
          {
            exerciseName: 'Romanian Deadlift',
            muscleGroup: 'Hamstrings',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '10', actualReps: 10, weight: 80, isCompleted: true },
              { setNumber: 2, targetReps: '10', actualReps: 10, weight: 85, isCompleted: true },
            ],
          },
        ],
      },
      {
        daysAgo: 3,
        dayName: 'Wednesday',
        workoutName: 'Push Hypertrophy',
        duration: 50,
        caloriesBurned: 330,
        exercises: [
          {
            exerciseName: 'Bench Press',
            muscleGroup: 'Chest',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '6', actualReps: 6, weight: 85, isCompleted: true },
              { setNumber: 2, targetReps: '5', actualReps: 5, weight: 90, isCompleted: true },
            ],
          },
          {
            exerciseName: 'Overhead Press',
            muscleGroup: 'Shoulders',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '8', actualReps: 8, weight: 50, isCompleted: true },
              { setNumber: 2, targetReps: '8', actualReps: 8, weight: 52.5, isCompleted: true },
            ],
          },
        ],
      },
      {
        daysAgo: 1,
        dayName: 'Yesterday',
        workoutName: 'Pull & Posterior Chain',
        duration: 54,
        caloriesBurned: 375,
        exercises: [
          {
            exerciseName: 'Deadlift',
            muscleGroup: 'Back',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '5', actualReps: 5, weight: 135, isCompleted: true },
              { setNumber: 2, targetReps: '3', actualReps: 3, weight: 145, isCompleted: true },
            ],
          },
          {
            exerciseName: 'Lat Pulldown',
            muscleGroup: 'Back',
            isCompleted: true,
            sets: [
              { setNumber: 1, targetReps: '10', actualReps: 10, weight: 62.5, isCompleted: true },
              { setNumber: 2, targetReps: '10', actualReps: 10, weight: 65, isCompleted: true },
            ],
          },
        ],
      },
    ];

    await WorkoutSession.insertMany(
      sessions.map((s) => ({
        userId: userObjectId,
        dayName: s.dayName,
        workoutName: s.workoutName,
        date: dateOffsetObj(s.daysAgo),
        exercises: s.exercises,
        isCompleted: true,
        duration: s.duration,
        caloriesBurned: s.caloriesBurned,
        notes: DEMO_MARKER,
      }))
    );

    // 3. Seed PRs for Bench Press, Squat, Deadlift
    const prEntries = [
      { exerciseName: 'Bench Press', date: dateOffsetObj(12), bestWeight: 82.5, bestReps: 6, totalSets: 3, totalVolume: 1735, personalRecord: true },
      { exerciseName: 'Bench Press', date: dateOffsetObj(3), bestWeight: 90, bestReps: 5, totalSets: 2, totalVolume: 960, personalRecord: true },
      { exerciseName: 'Squat', date: dateOffsetObj(6), bestWeight: 115, bestReps: 5, totalSets: 3, totalVolume: 1835, personalRecord: true },
      { exerciseName: 'Deadlift', date: dateOffsetObj(9), bestWeight: 130, bestReps: 5, totalSets: 2, totalVolume: 1250, personalRecord: true },
      { exerciseName: 'Deadlift', date: dateOffsetObj(1), bestWeight: 145, bestReps: 3, totalSets: 2, totalVolume: 1110, personalRecord: true },
    ];

    await ExerciseHistory.insertMany(
      prEntries.map((p) => ({
        userId: userObjectId,
        ...p,
      }))
    );

    // 4. Seed demo community messages
    await seedDemoCommunity(user.id!, user.name || 'Athlete');

    return NextResponse.json({
      success: true,
      data: { alreadySeeded: false, isDemoSeeded: true },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to load demo data' }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const user = await requireAuth();
    await connectDB();
    const userObjectId = new mongoose.Types.ObjectId(user.id!);

    const demoSessions = await WorkoutSession.find({
      userId: userObjectId,
      notes: DEMO_MARKER,
    })
      .select('date')
      .lean();

    const demoDates = demoSessions.map((s) => s.date);

    await Promise.all([
      DietLog.deleteMany({ userId: userObjectId, notes: DEMO_MARKER }),
      WorkoutSession.deleteMany({ userId: userObjectId, notes: DEMO_MARKER }),
      demoDates.length > 0
        ? ExerciseHistory.deleteMany({
            userId: userObjectId,
            date: { $in: demoDates },
          })
        : Promise.resolve(),
    ]);

    return NextResponse.json({
      success: true,
      data: { isDemoSeeded: false },
    });
  } catch (error: any) {
    if (error.message === 'Unauthorized') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: 'Failed to clear demo data' }, { status: 500 });
  }
}
