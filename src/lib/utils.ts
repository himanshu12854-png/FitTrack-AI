import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

export function getTodayDate(timezone = 'UTC'): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date()); // Formats as YYYY-MM-DD
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

export function getWeekStart(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is Sunday
  const monday = new Date(d.setDate(diff));
  return monday.toISOString().split('T')[0];
}

export function getDayName(dateInput?: Date | string): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(d);
}

// Mifflin-St Jeor Equation
export function calculateBMR(
  weightKg: number,
  heightCm: number,
  age: number,
  gender: 'male' | 'female' | 'other'
): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (gender === 'female') return base - 161;
  if (gender === 'other') return base - 78;
  return base + 5;
}

export function calculateTDEE(
  bmr: number,
  activityLevel: 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active'
): number {
  const multiplier = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9,
  }[activityLevel] || 1.375;

  return Math.round(bmr * multiplier);
}

/**
 * Computes a safe daily calorie goal from TDEE using standard clinical floors
 * (1200 kcal female, 1500 kcal male, 1350 kcal other) and capped surpluses/deficits.
 */
export function calculateDailyCalorieGoal(
  tdee: number,
  goal: 'lose_weight' | 'maintain' | 'build_muscle' | 'improve_endurance' | 'general_fitness',
  gender: 'male' | 'female' | 'other' = 'male'
): number {
  const safeFloor = gender === 'female' ? 1200 : gender === 'other' ? 1350 : 1500;

  let target = tdee;
  if (goal === 'lose_weight') {
    // Cap deficit at the smaller of 500 kcal or 20% of TDEE
    const deficit = Math.min(500, Math.round(tdee * 0.2));
    target = tdee - deficit;
  } else if (goal === 'build_muscle') {
    // Lean surplus of ~300 kcal, capped at 500 kcal
    target = tdee + 300;
  } else if (goal === 'improve_endurance') {
    target = tdee + 150;
  }

  return Math.max(safeFloor, Math.round(target));
}

export function calculateMacroTargets(
  calories: number,
  goal: 'lose_weight' | 'maintain' | 'build_muscle' | 'improve_endurance' | 'general_fitness'
) {
  let proteinRatio = 0.3;
  let carbsRatio = 0.45;
  let fatsRatio = 0.25;

  if (goal === 'build_muscle') {
    proteinRatio = 0.35;
    carbsRatio = 0.45;
    fatsRatio = 0.2;
  } else if (goal === 'lose_weight') {
    proteinRatio = 0.35;
    carbsRatio = 0.35;
    fatsRatio = 0.3;
  } else if (goal === 'improve_endurance') {
    proteinRatio = 0.25;
    carbsRatio = 0.55;
    fatsRatio = 0.2;
  }

  return {
    protein: Math.round((calories * proteinRatio) / 4), // 4 kcal per gram
    carbs: Math.round((calories * carbsRatio) / 4),     // 4 kcal per gram
    fats: Math.round((calories * fatsRatio) / 9),       // 9 kcal per gram
  };
}
