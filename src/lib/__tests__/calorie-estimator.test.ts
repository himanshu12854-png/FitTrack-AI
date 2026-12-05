import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFoodItemFromPer100g,
  calculateMealFromParsedItems,
  type AIParsedMeal,
} from '../calorie-estimator.ts';
import { calculateBMR, calculateDailyCalorieGoal, calculateTDEE } from '../utils.ts';

describe('hybrid calorie estimation (10+ common foods & meals)', () => {
  const cases: Array<{
    label: string;
    meal: AIParsedMeal;
    minCalories: number;
    maxCalories: number;
  }> = [
    {
      label: '1. Grilled chicken breast (150g cooked)',
      meal: {
        items: [
          { name: 'chicken breast', quantity: 150, unit: 'g', estimatedGrams: 150, cookingMethod: 'grilled', rawOrCooked: 'cooked', confidence: 0.95, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 230,
      maxCalories: 270,
    },
    {
      label: '2. Steamed white rice (1 cup = 150g cooked)',
      meal: {
        items: [
          { name: 'white rice', quantity: 1, unit: 'cup', estimatedGrams: 150, cookingMethod: 'steamed', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 180,
      maxCalories: 210,
    },
    {
      label: '3. 2 boiled eggs (100g)',
      meal: {
        items: [
          { name: 'boiled egg', quantity: 2, unit: 'piece', estimatedGrams: 100, cookingMethod: 'boiled', rawOrCooked: 'cooked', confidence: 0.95, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 130,
      maxCalories: 160,
    },
    {
      label: '4. Medium banana (118g)',
      meal: {
        items: [
          { name: 'banana', quantity: 1, unit: 'piece', estimatedGrams: 118, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.95, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 95,
      maxCalories: 115,
    },
    {
      label: '5. Rolled oats (50g dry) + whole milk (200ml)',
      meal: {
        items: [
          { name: 'rolled oats', quantity: 50, unit: 'g', estimatedGrams: 50, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'whole milk', quantity: 200, unit: 'ml', estimatedGrams: 200, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 290,
      maxCalories: 335,
    },
    {
      label: '6. Grilled salmon (170g) with broccoli (150g)',
      meal: {
        items: [
          { name: 'salmon', quantity: 170, unit: 'g', estimatedGrams: 170, cookingMethod: 'grilled', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'broccoli', quantity: 150, unit: 'g', estimatedGrams: 150, cookingMethod: 'steamed', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 370,
      maxCalories: 430,
    },
    {
      label: '7. Greek yogurt (150g) with almonds (20g)',
      meal: {
        items: [
          { name: 'greek yogurt', quantity: 150, unit: 'g', estimatedGrams: 150, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'almonds', quantity: 20, unit: 'g', estimatedGrams: 20, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 185,
      maxCalories: 225,
    },
    {
      label: '8. Whole wheat bread (2 slices = 60g) + 1 tbsp olive oil (14g)',
      meal: {
        items: [
          { name: 'whole wheat bread', quantity: 2, unit: 'piece', estimatedGrams: 60, cookingMethod: 'raw', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'olive oil', quantity: 1, unit: 'tbsp', estimatedGrams: 14, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: true },
        ],
        needsClarification: false,
      },
      minCalories: 250,
      maxCalories: 295,
    },
    {
      label: '9. Chicken breast (150g) + white rice (150g) + broccoli (100g)',
      meal: {
        items: [
          { name: 'chicken breast', quantity: 150, unit: 'g', estimatedGrams: 150, cookingMethod: 'grilled', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'white rice', quantity: 150, unit: 'g', estimatedGrams: 150, cookingMethod: 'steamed', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'broccoli', quantity: 100, unit: 'g', estimatedGrams: 100, cookingMethod: 'steamed', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 450,
      maxCalories: 500,
    },
    {
      label: '10. Medium apple (180g) + baked sweet potato (150g)',
      meal: {
        items: [
          { name: 'apple', quantity: 1, unit: 'piece', estimatedGrams: 180, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: false },
          { name: 'sweet potato', quantity: 150, unit: 'g', estimatedGrams: 150, cookingMethod: 'baked', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false },
        ],
        needsClarification: false,
      },
      minCalories: 210,
      maxCalories: 250,
    },
  ];

  for (const tc of cases) {
    it(tc.label, async () => {
      const result = await calculateMealFromParsedItems(tc.meal, {
        allowExternalLookup: false,
      });
      assert.ok(
        result.totals.calories >= tc.minCalories && result.totals.calories <= tc.maxCalories,
        `Expected ${tc.label} to be between ${tc.minCalories} and ${tc.maxCalories} kcal, got ${result.totals.calories}`
      );
    });
  }

  it('distinguishes raw vs cooked rice weight accurately', async () => {
    const cooked = await calculateMealFromParsedItems(
      {
        items: [{ name: 'white rice', quantity: 100, unit: 'g', estimatedGrams: 100, cookingMethod: 'steamed', rawOrCooked: 'cooked', confidence: 0.9, addedFatOrSugarMentioned: false }],
        needsClarification: false,
      },
      { allowExternalLookup: false }
    );
    const raw = await calculateMealFromParsedItems(
      {
        items: [{ name: 'white rice', quantity: 100, unit: 'g', estimatedGrams: 100, cookingMethod: 'raw', rawOrCooked: 'raw', confidence: 0.9, addedFatOrSugarMentioned: false }],
        needsClarification: false,
      },
      { allowExternalLookup: false }
    );
    assert.ok(raw.totals.calories > cooked.totals.calories * 2);
  });

  it('flags >10% Atwater mismatch and falls back when DB calories are >25% off', () => {
    const calculated = calculateFoodItemFromPer100g(
      {
        name: 'Corrupted Entry',
        quantity: 100,
        unit: 'g',
        estimatedGrams: 100,
        cookingMethod: 'unknown',
        rawOrCooked: 'cooked',
        confidence: 0.8,
        addedFatOrSugarMentioned: false,
      },
      {
        name: 'Corrupted Entry',
        caloriesPer100g: 900,
        proteinPer100g: 20,
        carbsPer100g: 10,
        fatPer100g: 5,
        source: 'Open Food Facts',
      }
    );
    assert.equal(calculated.atwaterMismatch, true);
    assert.equal(calculated.atwaterCalories, 165);
    assert.equal(calculated.calories, 165);
  });

  it('enforces Mifflin-St Jeor BMR, TDEE, and safe calorie goal floors', () => {
    const bmr = calculateBMR(55, 160, 30, 'female');
    const tdee = calculateTDEE(bmr, 'sedentary');
    const goal = calculateDailyCalorieGoal(tdee, 'lose_weight', 'female');
    assert.ok(goal >= 1200);
  });
});
