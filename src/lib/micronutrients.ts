import FoodNutritionCache from '@/models/FoodNutritionCache';
import type { IMicronutrients, NutrientSource } from '@/models/DietLog';
import { geminiClient } from '@/lib/gemini';
import { FOOD_CATALOG } from '@/lib/food-catalog';

export interface NutritionLookupResult {
  displayName: string;
  servingSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  micronutrients: IMicronutrients;
  source: NutrientSource;
  fdcId?: number;
  isEstimate: boolean;
}

const BUILTIN_NUTRITION_DB = FOOD_CATALOG;

function stripKeywords(item: (typeof BUILTIN_NUTRITION_DB)[number]): NutritionLookupResult {
  return {
    displayName: item.displayName,
    servingSize: item.servingSize,
    calories: item.calories,
    protein: item.protein,
    carbs: item.carbs,
    fats: item.fats,
    micronutrients: item.micronutrients,
    source: item.source,
    isEstimate: false,
  };
}

export function searchBuiltinFoods(query: string, limit = 12): NutritionLookupResult[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 2) return [];

  const exact: NutritionLookupResult[] = [];
  const partial: NutritionLookupResult[] = [];

  for (const item of BUILTIN_NUTRITION_DB) {
    const nameLower = item.displayName.toLowerCase();
    if (nameLower === normalized || item.keywords.some((kw) => kw === normalized)) {
      exact.push(stripKeywords(item));
    } else if (
      nameLower.includes(normalized) ||
      item.keywords.some((kw) => kw.includes(normalized) || normalized.includes(kw))
    ) {
      partial.push(stripKeywords(item));
    }
  }

  return [...exact, ...partial].slice(0, limit);
}

function matchBuiltinFood(normalized: string): NutritionLookupResult | null {
  for (const item of BUILTIN_NUTRITION_DB) {
    if (
      item.displayName.toLowerCase() === normalized ||
      item.keywords.some((kw) => normalized.includes(kw) || kw.includes(normalized))
    ) {
      return stripKeywords(item);
    }
  }
  return null;
}

async function fetchFromUsdaFdc(query: string): Promise<NutritionLookupResult | null> {
  const usdaKey = process.env.USDA_API_KEY;
  if (!usdaKey) return null;

  try {
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(
      usdaKey
    )}&query=${encodeURIComponent(query)}&pageSize=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const json = await res.json();
    const food = json?.foods?.[0];
    if (!food || !Array.isArray(food.foodNutrients)) return null;

    const getNutrient = (id: number) => {
      const n = food.foodNutrients.find((x: any) => x.nutrientId === id);
      return typeof n?.value === 'number' && n.value > 0 ? Math.round(n.value * 100) / 100 : 0;
    };

    return {
      displayName: food.description || query,
      servingSize: food.servingSize
        ? `${food.servingSize}${food.servingSizeUnit || 'g'}`
        : '100g',
      calories: Math.round(getNutrient(1008)),
      protein: Math.round(getNutrient(1003)),
      carbs: Math.round(getNutrient(1005)),
      fats: Math.round(getNutrient(1004)),
      micronutrients: {
        fiber_g: getNutrient(1079),
        iron_mg: getNutrient(1089),
        calcium_mg: getNutrient(1087),
        vitaminC_mg: getNutrient(1162),
        vitaminD_mcg: getNutrient(1114),
        vitaminB12_mcg: getNutrient(1178),
        potassium_mg: getNutrient(1092),
        sodium_mg: getNutrient(1093),
      },
      source: 'USDA FoodData Central',
      fdcId: food.fdcId,
      isEstimate: false,
    };
  } catch {
    return null;
  }
}

async function estimateWithAi(query: string): Promise<NutritionLookupResult | null> {
  if (!geminiClient) return null;
  try {
    const model = geminiClient.getGenerativeModel({
      model: 'gemini-2.5-flash',
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });
    const prompt = `Provide an approximate nutrition and micronutrient estimate for 1 standard serving of "${query}".
Return ONLY valid JSON:
{
  "displayName": "string",
  "servingSize": "string",
  "calories": number,
  "protein": number,
  "carbs": number,
  "fats": number,
  "micronutrients": {
    "fiber_g": number,
    "iron_mg": number,
    "calcium_mg": number,
    "vitaminC_mg": number,
    "vitaminD_mcg": number,
    "vitaminB12_mcg": number,
    "potassium_mg": number,
    "sodium_mg": number
  }
}`;
    const result = await model.generateContent(prompt);
    const parsed = JSON.parse(result.response.text());
    if (typeof parsed?.calories !== 'number') return null;
    return {
      displayName: String(parsed.displayName || query),
      servingSize: String(parsed.servingSize || '1 serving'),
      calories: Math.max(0, Math.round(parsed.calories)),
      protein: Math.max(0, Math.round(parsed.protein || 0)),
      carbs: Math.max(0, Math.round(parsed.carbs || 0)),
      fats: Math.max(0, Math.round(parsed.fats || 0)),
      micronutrients: parsed.micronutrients || {},
      source: 'AI Estimate',
      isEstimate: true,
    };
  } catch {
    return null;
  }
}

export async function lookupFoodNutrition(
  query: string,
  options: { allowAiEstimate?: boolean } = {}
): Promise<NutritionLookupResult | null> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return null;

  // 1. Check MongoDB cache
  const cached = await FoodNutritionCache.findOne({ normalizedName: normalized }).lean();
  if (cached) {
    return {
      displayName: cached.displayName,
      servingSize: cached.servingSize,
      calories: cached.calories,
      protein: cached.protein,
      carbs: cached.carbs,
      fats: cached.fats,
      micronutrients: cached.micronutrients || {},
      source: cached.source,
      fdcId: cached.fdcId,
      isEstimate: cached.isEstimate,
    };
  }

  // 2. Try USDA FoodData Central (when USDA_API_KEY env var is set), then built-in structured DB
  let match = await fetchFromUsdaFdc(normalized);
  if (!match) {
    match = matchBuiltinFood(normalized);
  }

  // 3. Optional AI fallback ONLY when explicitly requested, never overwriting DB values
  if (!match && options.allowAiEstimate) {
    match = await estimateWithAi(query.trim());
  }

  if (!match) return null;

  // Cache non-null match
  await FoodNutritionCache.findOneAndUpdate(
    { normalizedName: normalized },
    {
      $set: {
        normalizedName: normalized,
        ...match,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    },
    { upsert: true }
  ).catch(() => {});

  return match;
}
