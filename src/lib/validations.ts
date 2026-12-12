import { z } from 'zod';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters')
  .max(24, 'Username cannot exceed 24 characters')
  .regex(/^[a-z0-9_]+$/, 'Username can only contain letters, numbers, and underscores');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Must contain at least one number');

export const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
  username: usernameSchema,
  email: z.string().email('Please enter a valid email address'),
  password: passwordSchema,
});

export const setPasswordSchema = z.object({
  password: passwordSchema,
});

/** Set/update a security question from the (authenticated) settings page. */
export const securityQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(10, 'Security question must be at least 10 characters')
    .max(200, 'Security question cannot exceed 200 characters'),
  answer: z
    .string()
    .trim()
    .min(2, 'Answer must be at least 2 characters')
    .max(200, 'Answer cannot exceed 200 characters'),
  // Required only when replacing an existing security question on an
  // account that has a password.
  currentPassword: z.string().optional(),
});

/** Optional security question fields accepted at sign-up. */
export const registerSchemaWithSecurity = registerSchema.extend({
  securityQuestion: z.string().trim().min(10).max(200).optional(),
  securityAnswer: z.string().trim().min(2).max(200).optional(),
});

/** Lookup: does an email/username have a security question? */
export const securityQuestionLookupSchema = z.object({
  identifier: z.string().trim().min(3, 'Please enter your email or username').max(320),
});

/** Verify the answer and set a new password. */
export const resetPasswordSchema = z.object({
  identifier: z.string().trim().min(3, 'Please enter your email or username').max(320),
  answer: z.string().trim().min(1, 'Please enter your answer').max(200),
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const micronutrientsSchema = z
  .object({
    fiber_g: z.number().min(0).max(500).optional(),
    iron_mg: z.number().min(0).max(500).optional(),
    calcium_mg: z.number().min(0).max(10000).optional(),
    vitaminC_mg: z.number().min(0).max(5000).optional(),
    vitaminD_mcg: z.number().min(0).max(1000).optional(),
    vitaminB12_mcg: z.number().min(0).max(1000).optional(),
    potassium_mg: z.number().min(0).max(20000).optional(),
    sodium_mg: z.number().min(0).max(20000).optional(),
  })
  .optional();

export const foodEntrySchema = z.object({
  name: z.string().trim().min(1, 'Food name is required').max(120),
  calories: z.number().min(0, 'Calories cannot be negative').max(20000),
  protein: z.number().min(0, 'Protein cannot be negative').max(2000).default(0),
  carbs: z.number().min(0, 'Carbs cannot be negative').max(2000).default(0),
  fats: z.number().min(0, 'Fats cannot be negative').max(2000).default(0),
  servingSize: z.string().trim().max(80).optional().default('1 serving'),
  servingQuantity: z.number().min(0.001, 'Quantity must be greater than 0').max(1000).default(1),
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snacks']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  micronutrients: micronutrientsSchema,
  nutrientSource: z
    .enum(['USDA FoodData Central', 'Built-in Nutrition DB', 'AI Estimate', 'Manual'])
    .optional(),
  isEstimate: z.boolean().optional(),
});

export const updateFoodEntrySchema = foodEntrySchema.partial().extend({
  entryId: z.string().min(1, 'Entry ID is required'),
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snacks']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
});

export const exerciseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Exercise name must be at least 2 characters')
    .max(100, 'Exercise name cannot exceed 100 characters'),
  muscleGroup: z.string().default('Full Body'),
  sets: z.number().int().min(1, 'Sets must be at least 1').max(20),
  reps: z.string().min(1, 'Reps format required (e.g. 8-12)'),
  restSeconds: z.number().int().min(0).max(600).default(60),
  notes: z.string().optional(),
  order: z.number().int().default(0),
});

export const workoutDaySchema = z.object({
  dayName: z.string().min(1, 'Day name is required'),
  name: z.string().min(1, 'Routine name is required'),
  isRestDay: z.boolean().default(false),
  exercises: z.array(exerciseSchema).default([]),
});

export const workoutPlanSchema = z.object({
  name: z.string().min(2, 'Plan name must be at least 2 characters').max(100),
  description: z.string().optional(),
  days: z.array(workoutDaySchema).min(1, 'Plan must include at least one day'),
  isActive: z.boolean().default(true),
  createdBy: z.enum(['user', 'ai']).default('user'),
});

export const setRecordSchema = z.object({
  setNumber: z.number().int().min(1),
  targetReps: z.string(),
  actualReps: z.number().int().min(0).optional(),
  weight: z.number().min(0).optional(),
  isCompleted: z.boolean().default(false),
});

export const sessionExerciseSchema = z.object({
  exerciseName: z
    .string()
    .trim()
    .min(2, 'Exercise name must be at least 2 characters')
    .max(100, 'Exercise name cannot exceed 100 characters'),
  muscleGroup: z.string().optional(),
  sets: z.array(setRecordSchema),
  isCompleted: z.boolean().default(false),
});

export const workoutSessionSchema = z.object({
  workoutPlanId: z.string().optional(),
  dayName: z.string().min(1),
  workoutName: z.string().min(1),
  date: z.string().or(z.date()),
  exercises: z.array(sessionExerciseSchema),
  isCompleted: z.boolean().default(false),
  duration: z.number().int().min(0).max(1440).optional(),
  caloriesBurned: z.number().min(0).max(10000).optional(),
  notes: z.string().max(1000).optional(),
});

export const unitPreferencesSchema = z.object({
  system: z.enum(['metric', 'imperial', 'custom']).default('metric'),
  heightUnit: z.enum(['cm', 'mm', 'm', 'in', 'ft', 'ft_in']).default('cm'),
  weightUnit: z.enum(['kg', 'lb', 'g', 'oz', 'st']).default('kg'),
  foodUnit: z.enum(['g', 'oz', 'lb', 'ml', 'cup', 'tbsp', 'tsp', 'piece']).default('g'),
});

export const fitnessProfileSchema = z.object({
  age: z.number().int().min(13).max(120).optional(),
  gender: z.enum(['male', 'female', 'other']).optional(),
  height: z.number().min(50).max(280).optional(),
  weight: z.number().min(20).max(450).optional(),
  activityLevel: z.enum(['sedentary', 'light', 'moderate', 'active', 'very_active']).default('moderate'),
  fitnessGoal: z.enum(['lose_weight', 'maintain', 'build_muscle', 'improve_endurance', 'general_fitness']).default('build_muscle'),
  dailyCalorieTarget: z.number().min(800).max(10000).default(2000),
  proteinTarget: z.number().min(0).max(600).default(150),
  carbsTarget: z.number().min(0).max(1000).default(250),
  fatsTarget: z.number().min(0).max(500).default(65),
  timezone: z.string().default('UTC'),
  unitPreferences: unitPreferencesSchema.optional(),
  isOnboarded: z.boolean().optional(),
});

export const aiChatMessageSchema = z.object({
  conversationId: z.string().optional(),
  message: z.string().min(1, 'Message cannot be empty').max(4000),
  includeContext: z.boolean().default(true),
});
