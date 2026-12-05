import { z } from 'zod';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { FOOD_CATALOG } from './food-catalog.ts';
import type { NutrientSource } from '../types/index.ts';

export const aiParsedFoodItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z.number().positive().max(1000).default(1),
  unit: z.enum(['g', 'oz', 'lb', 'ml', 'cup', 'tbsp', 'tsp', 'piece']).default('g'),
  estimatedGrams: z.number().positive().max(5000),
  cookingMethod: z
    .enum(['raw', 'boiled', 'steamed', 'grilled', 'baked', 'fried', 'roasted', 'stir_fried', 'unknown'])
    .default('unknown'),
  rawOrCooked: z.enum(['raw', 'cooked']).default('cooked'),
  confidence: z.number().min(0).max(1).default(0.8),
  addedFatOrSugarMentioned: z.boolean().default(false),
});

export const aiParsedMealSchema = z.object({
  items: z.array(aiParsedFoodItemSchema).max(25),
  needsClarification: z.boolean().default(false),
  clarifyingQuestion: z.string().trim().max(240).optional(),
});

export type AIParsedFoodItem = z.infer<typeof aiParsedFoodItemSchema>;
export type AIParsedMeal = z.infer<typeof aiParsedMealSchema>;

export interface Per100gNutrition {
  name: string;
  caloriesPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  source: NutrientSource;
}

export interface CalculatedFoodItem {
  name: string;
  quantity: number;
  unit: AIParsedFoodItem['unit'];
  estimatedGrams: number;
  cookingMethod: AIParsedFoodItem['cookingMethod'];
  rawOrCooked: AIParsedFoodItem['rawOrCooked'];
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  confidence: number;
  source: NutrientSource;
  atwaterCalories: number;
  atwaterMismatch: boolean;
  mismatchNote?: string;
}

export interface MealEstimationResult {
  items: CalculatedFoodItem[];
  totals: {
    calories: number;
    protein: number;
    carbs: number;
    fats: number;
  };
  overallConfidence: number;
  needsClarification: boolean;
  clarifyingQuestion?: string;
}

/**
 * Curated per-100g reference values (USDA-aligned) for common whole foods,
 * explicitly distinguishing raw vs cooked states where water absorption/loss matters.
 */
const CORE_PER_100G_DB: Array<{ keywords: string[]; rawOrCooked?: 'raw' | 'cooked'; data: Per100gNutrition }> = [
  {
    keywords: ['chicken breast', 'grilled chicken', 'chicken'],
    rawOrCooked: 'cooked',
    data: { name: 'Chicken Breast (Cooked)', caloriesPer100g: 165, proteinPer100g: 31, carbsPer100g: 0, fatPer100g: 3.6, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['chicken breast', 'raw chicken'],
    rawOrCooked: 'raw',
    data: { name: 'Chicken Breast (Raw)', caloriesPer100g: 120, proteinPer100g: 22.5, carbsPer100g: 0, fatPer100g: 2.6, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['white rice', 'steamed rice', 'basmati rice', 'rice'],
    rawOrCooked: 'cooked',
    data: { name: 'White Rice (Cooked)', caloriesPer100g: 130, proteinPer100g: 2.7, carbsPer100g: 28.2, fatPer100g: 0.3, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['white rice', 'uncooked rice', 'dry rice', 'rice'],
    rawOrCooked: 'raw',
    data: { name: 'White Rice (Raw/Dry)', caloriesPer100g: 365, proteinPer100g: 7.1, carbsPer100g: 80, fatPer100g: 0.7, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['brown rice'],
    rawOrCooked: 'cooked',
    data: { name: 'Brown Rice (Cooked)', caloriesPer100g: 112, proteinPer100g: 2.6, carbsPer100g: 23.5, fatPer100g: 0.9, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['egg', 'eggs', 'boiled egg', 'scrambled egg'],
    data: { name: 'Whole Egg', caloriesPer100g: 143, proteinPer100g: 12.6, carbsPer100g: 0.7, fatPer100g: 9.5, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['oats', 'oatmeal', 'rolled oats'],
    rawOrCooked: 'raw',
    data: { name: 'Rolled Oats (Dry)', caloriesPer100g: 379, proteinPer100g: 13.2, carbsPer100g: 67.7, fatPer100g: 6.5, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['oatmeal', 'cooked oats', 'porridge'],
    rawOrCooked: 'cooked',
    data: { name: 'Oatmeal (Cooked in Water)', caloriesPer100g: 71, proteinPer100g: 2.5, carbsPer100g: 12, fatPer100g: 1.5, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['banana'],
    data: { name: 'Banana', caloriesPer100g: 89, proteinPer100g: 1.1, carbsPer100g: 22.8, fatPer100g: 0.3, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['apple'],
    data: { name: 'Apple', caloriesPer100g: 52, proteinPer100g: 0.3, carbsPer100g: 13.8, fatPer100g: 0.2, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['salmon', 'grilled salmon'],
    rawOrCooked: 'cooked',
    data: { name: 'Atlantic Salmon (Cooked)', caloriesPer100g: 206, proteinPer100g: 22.1, carbsPer100g: 0, fatPer100g: 12.4, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['greek yogurt', 'yogurt'],
    data: { name: 'Plain Greek Yogurt', caloriesPer100g: 59, proteinPer100g: 10.2, carbsPer100g: 3.6, fatPer100g: 0.4, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['whole wheat bread', 'brown bread', 'bread', 'toast'],
    data: { name: 'Whole Wheat Bread', caloriesPer100g: 247, proteinPer100g: 13, carbsPer100g: 41, fatPer100g: 3.4, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['broccoli'],
    data: { name: 'Broccoli', caloriesPer100g: 34, proteinPer100g: 2.8, carbsPer100g: 6.6, fatPer100g: 0.4, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['olive oil', 'oil'],
    data: { name: 'Olive Oil', caloriesPer100g: 884, proteinPer100g: 0, carbsPer100g: 0, fatPer100g: 100, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['almonds', 'almond'],
    data: { name: 'Almonds', caloriesPer100g: 579, proteinPer100g: 21.2, carbsPer100g: 21.6, fatPer100g: 49.9, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['milk', 'whole milk'],
    data: { name: 'Whole Milk', caloriesPer100g: 61, proteinPer100g: 3.2, carbsPer100g: 4.8, fatPer100g: 3.3, source: 'Built-in Nutrition DB' },
  },
  {
    keywords: ['sweet potato'],
    data: { name: 'Sweet Potato (Baked)', caloriesPer100g: 90, proteinPer100g: 2, carbsPer100g: 20.7, fatPer100g: 0.2, source: 'Built-in Nutrition DB' },
  },
];

function extractGramsFromServing(servingSize: string): number {
  const parenMatch = servingSize.match(/\((\d+(?:\.\d+)?)\s*(?:g|ml)\)/i);
  if (parenMatch) return Number(parenMatch[1]);
  const directMatch = servingSize.match(/^(\d+(?:\.\d+)?)\s*(?:g|ml)$/i);
  if (directMatch) return Number(directMatch[1]);
  return 100;
}

export function lookupLocalPer100g(
  foodName: string,
  rawOrCooked: 'raw' | 'cooked' = 'cooked'
): Per100gNutrition | null {
  const q = foodName.trim().toLowerCase();

  // 1. Check state-aware core DB first
  for (const entry of CORE_PER_100G_DB) {
    if (entry.rawOrCooked && entry.rawOrCooked !== rawOrCooked) continue;
    if (entry.keywords.some((kw) => q === kw || q.includes(kw))) {
      return entry.data;
    }
  }
  for (const entry of CORE_PER_100G_DB) {
    if (entry.keywords.some((kw) => q.includes(kw))) {
      return entry.data;
    }
  }

  // 2. Fallback to FitTrack's built-in FOOD_CATALOG normalized to per-100g
  for (const item of FOOD_CATALOG) {
    const nameLower = item.displayName.toLowerCase();
    if (nameLower === q || item.keywords.some((kw) => q.includes(kw) || kw.includes(q))) {
      const baseGrams = extractGramsFromServing(item.servingSize);
      const factor = baseGrams > 0 ? 100 / baseGrams : 1;
      return {
        name: item.displayName,
        caloriesPer100g: Math.round(item.calories * factor * 10) / 10,
        proteinPer100g: Math.round(item.protein * factor * 10) / 10,
        carbsPer100g: Math.round(item.carbs * factor * 10) / 10,
        fatPer100g: Math.round(item.fats * factor * 10) / 10,
        source: 'Built-in Nutrition DB',
      };
    }
  }

  return null;
}

export async function lookupOpenFoodFactsPer100g(
  foodName: string
): Promise<Per100gNutrition | null> {
  try {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
      foodName
    )}&search_simple=1&action=process&json=1&page_size=3`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'FitTrackAI/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const products: Array<Record<string, any>> = Array.isArray(json?.products)
      ? json.products
      : [];

    for (const product of products) {
      const n = product?.nutriments;
      if (!n) continue;
      const kcal = Number(n['energy-kcal_100g'] ?? n['energy-kcal']);
      const protein = Number(n['proteins_100g'] ?? 0);
      const carbs = Number(n['carbohydrates_100g'] ?? 0);
      const fat = Number(n['fat_100g'] ?? 0);
      if (Number.isFinite(kcal) && kcal > 0) {
        return {
          name: String(product.product_name || foodName).trim(),
          caloriesPer100g: Math.round(kcal * 10) / 10,
          proteinPer100g: Math.max(0, Math.round(protein * 10) / 10),
          carbsPer100g: Math.max(0, Math.round(carbs * 10) / 10),
          fatPer100g: Math.max(0, Math.round(fat * 10) / 10),
          source: 'Open Food Facts',
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Pure deterministic calculation for a parsed food item using per-100g DB values
 * and Atwater cross-checking (4 kcal/g protein, 4 kcal/g carbs, 9 kcal/g fat).
 */
export function calculateFoodItemFromPer100g(
  parsed: AIParsedFoodItem,
  per100g: Per100gNutrition
): CalculatedFoodItem {
  const factor = parsed.estimatedGrams / 100;
  const protein = Math.round(per100g.proteinPer100g * factor * 10) / 10;
  const carbs = Math.round(per100g.carbsPer100g * factor * 10) / 10;
  const fats = Math.round(per100g.fatPer100g * factor * 10) / 10;

  const dbCalories = Math.round(per100g.caloriesPer100g * factor);
  const atwaterCalories = Math.round(protein * 4 + carbs * 4 + fats * 9);

  const denom = Math.max(dbCalories, atwaterCalories, 1);
  const diffRatio = Math.abs(dbCalories - atwaterCalories) / denom;
  const atwaterMismatch = diffRatio > 0.1 && Math.abs(dbCalories - atwaterCalories) > 15;

  // Use Atwater if DB calories are missing/zero or wildly inconsistent (>25% off);
  // otherwise trust DB calories while flagging >10% divergence.
  let finalCalories = dbCalories;
  let mismatchNote: string | undefined;
  if (atwaterMismatch) {
    if (dbCalories <= 0 || diffRatio > 0.25) {
      finalCalories = atwaterCalories;
      mismatchNote = `Database calories (${dbCalories} kcal) differed >25% from Atwater macros (${atwaterCalories} kcal); used Atwater.`;
    } else {
      mismatchNote = `Database calories (${dbCalories} kcal) differ >10% from Atwater (${atwaterCalories} kcal).`;
    }
  }

  return {
    name: per100g.name || parsed.name,
    quantity: parsed.quantity,
    unit: parsed.unit,
    estimatedGrams: Math.round(parsed.estimatedGrams * 10) / 10,
    cookingMethod: parsed.cookingMethod,
    rawOrCooked: parsed.rawOrCooked,
    calories: Math.max(0, finalCalories),
    protein,
    carbs,
    fats,
    confidence: parsed.confidence,
    source: per100g.source,
    atwaterCalories,
    atwaterMismatch,
    mismatchNote,
  };
}

/**
 * Deduplicates parsed items with identical normalized name + cooking state so
 * the same food is never double-counted.
 */
export function deduplicateParsedItems(items: AIParsedFoodItem[]): AIParsedFoodItem[] {
  const seen = new Set<string>();
  const result: AIParsedFoodItem[] = [];
  for (const item of items) {
    const key = `${item.name.trim().toLowerCase()}::${item.rawOrCooked}::${item.cookingMethod}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export async function parseMealWithAI(input: {
  description?: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<AIParsedMeal> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  const geminiClient = new GoogleGenerativeAI(apiKey);

  const prompt = `You are a food parser. Extract each distinct food item from the user's meal description and/or photo.
RULES:
1. Do NOT calculate or output calories or macros.
2. Estimate typical average portion weights in grams (never inflate to restaurant/large portions unless explicitly stated).
3. Distinguish raw vs cooked state accurately (e.g. cooked white rice vs dry rice, cooked chicken vs raw chicken).
4. Include added oil, butter, or sugar ONLY if explicitly mentioned or clearly visible/implied (e.g. deep-fried).
5. Never double-count items.
6. If the portion size is genuinely ambiguous, set needsClarification=true with one short clarifyingQuestion, while still providing your best average-portion estimate.

Return ONLY valid JSON matching this schema:
{
  "items": [
    {
      "name": "string",
      "quantity": number,
      "unit": "g" | "oz" | "ml" | "cup" | "tbsp" | "tsp" | "piece",
      "estimatedGrams": number,
      "cookingMethod": "raw" | "boiled" | "steamed" | "grilled" | "baked" | "fried" | "roasted" | "stir_fried" | "unknown",
      "rawOrCooked": "raw" | "cooked",
      "confidence": number (0 to 1),
      "addedFatOrSugarMentioned": boolean
    }
  ],
  "needsClarification": boolean,
  "clarifyingQuestion": "string (optional)"
}

User meal description: ${input.description?.trim() || '(see attached meal photo)'}`;

  const model = geminiClient.getGenerativeModel({
    model: 'gemini-2.5-flash',
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  });

  const parts: Array<string | { inlineData: { data: string; mimeType: string } }> = [prompt];
  if (input.imageBase64 && input.imageMimeType) {
    parts.push({
      inlineData: {
        data: input.imageBase64,
        mimeType: input.imageMimeType,
      },
    });
  }

  const result = await model.generateContent(parts);
  const rawText = result.response.text();
  const parsedJson = JSON.parse(rawText);
  return aiParsedMealSchema.parse(parsedJson);
}

export async function estimateMealNutrition(input: {
  description?: string;
  imageBase64?: string;
  imageMimeType?: string;
  allowExternalLookup?: boolean;
}): Promise<MealEstimationResult> {
  const parsedMeal = await parseMealWithAI(input);
  return calculateMealFromParsedItems(parsedMeal, {
    allowExternalLookup: input.allowExternalLookup ?? true,
  });
}

export async function calculateMealFromParsedItems(
  parsedMeal: AIParsedMeal,
  options: { allowExternalLookup?: boolean } = {}
): Promise<MealEstimationResult> {
  const uniqueItems = deduplicateParsedItems(parsedMeal.items);
  const calculated: CalculatedFoodItem[] = [];

  for (const item of uniqueItems) {
    let per100g = lookupLocalPer100g(item.name, item.rawOrCooked);
    if (!per100g && options.allowExternalLookup !== false) {
      per100g = await lookupOpenFoodFactsPer100g(item.name);
    }

    if (!per100g) {
      // Conservative fallback when food is completely unknown in DBs
      per100g = {
        name: item.name,
        caloriesPer100g: 130,
        proteinPer100g: 6,
        carbsPer100g: 18,
        fatPer100g: 3.5,
        source: 'AI Estimate',
      };
    }

    calculated.push(calculateFoodItemFromPer100g(item, per100g));
  }

  const totals = calculated.reduce(
    (acc, item) => ({
      calories: Math.round(acc.calories + item.calories),
      protein: Math.round((acc.protein + item.protein) * 10) / 10,
      carbs: Math.round((acc.carbs + item.carbs) * 10) / 10,
      fats: Math.round((acc.fats + item.fats) * 10) / 10,
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 }
  );

  const overallConfidence =
    calculated.length > 0
      ? Math.round(
          (calculated.reduce((sum, i) => sum + i.confidence, 0) / calculated.length) * 100
        ) / 100
      : 0;

  return {
    items: calculated,
    totals,
    overallConfidence,
    needsClarification: parsedMeal.needsClarification,
    clarifyingQuestion: parsedMeal.clarifyingQuestion,
  };
}
