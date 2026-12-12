import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDailyDietTotals,
  calculateNetDailyCalories,
  calculateServingMultiplier,
  calculateWorkoutCaloriesBurned,
  computeScaledNutrition,
  convertNutrientUnit,
  formatDateInTimezone,
  formatLoggedServingSize,
  parseServingWeightGrams,
} from '../nutrition.ts';

describe('nutrition calculations (server-side)', () => {
  it('calculates totals for a single meal', () => {
    const totals = calculateDailyDietTotals({
      breakfast: [
        {
          name: 'Oatmeal with Whey',
          calories: 320,
          protein: 28,
          carbs: 40,
          fats: 5,
          servingQuantity: 1.5,
          micronutrients: {
            fiber_g: 4,
            iron_mg: 2.1,
            calcium_mg: 120,
          },
        },
      ],
    });

    assert.equal(totals.totalCalories, 480);
    assert.equal(totals.totalProtein, 42);
    assert.equal(totals.totalCarbs, 60);
    assert.equal(totals.totalFats, 8);
    assert.equal(totals.totalMicronutrients.fiber_g, 6);
    assert.equal(totals.totalMicronutrients.iron_mg, 3.15);
    assert.equal(totals.totalMicronutrients.calcium_mg, 180);
  });

  it('calculates totals across multiple meals in one day', () => {
    const totals = calculateDailyDietTotals({
      breakfast: [{ name: 'Eggs', calories: 140, protein: 12, carbs: 1, fats: 10, servingQuantity: 2 }],
      lunch: [{ name: 'Chicken Rice', calories: 550, protein: 45, carbs: 65, fats: 10, servingQuantity: 1 }],
      dinner: [{ name: 'Salmon', calories: 420, protein: 38, carbs: 0, fats: 26, servingQuantity: 1 }],
      snacks: [{ name: 'Banana', calories: 105, protein: 1, carbs: 27, fats: 0, servingQuantity: 1 }],
    });

    assert.equal(totals.totalCalories, 1355);
    assert.equal(totals.totalProtein, 108);
    assert.equal(totals.totalCarbs, 94);
    assert.equal(totals.totalFats, 56);
  });

  it('calculates workout calories burned and net daily calories', () => {
    const burned = calculateWorkoutCaloriesBurned({
      durationMinutes: 60,
      weightKg: 80,
      met: 5.0,
    });
    assert.equal(burned, 400);

    const net = calculateNetDailyCalories(2200, burned);
    assert.equal(net, 1800);
  });

  it('handles a day with no entries', () => {
    const totals = calculateDailyDietTotals(null);
    assert.equal(totals.totalCalories, 0);
    assert.equal(totals.totalProtein, 0);
    assert.equal(totals.totalCarbs, 0);
    assert.equal(totals.totalFats, 0);
    assert.equal(totals.totalMicronutrients.iron_mg, 0);
  });

  it('handles missing nutrient data and zero quantities safely', () => {
    const totals = calculateDailyDietTotals({
      lunch: [
        { name: 'Zero Qty Item', calories: 500, protein: 30, carbs: 40, fats: 20, servingQuantity: 0 },
        { name: 'Missing Macros', calories: 100, servingQuantity: 1 },
      ],
    });
    assert.equal(totals.totalCalories, 100);
    assert.equal(totals.totalProtein, 0);
    assert.equal(totals.totalMicronutrients.calcium_mg, 0);
  });

  it('converts nutrient units consistently and handles timezones', () => {
    assert.equal(convertNutrientUnit(1, 'g', 'mg'), 1000);
    assert.equal(convertNutrientUnit(2000, 'mcg', 'mg'), 2);
    assert.equal(convertNutrientUnit(418.4, 'kj', 'kcal'), 100);

    // Partial day boundary across UTC vs Asia/Kolkata (+05:30)
    const utcLateNight = new Date('2026-11-27T20:00:00.000Z');
    assert.equal(formatDateInTimezone(utcLateNight, 'UTC'), '2026-11-27');
    assert.equal(formatDateInTimezone(utcLateNight, 'Asia/Kolkata'), '2026-11-28');
  });

  it('parses DB serving weights and scales calories, macros, and micronutrients for g, mg, lb, and serving', () => {
    assert.equal(parseServingWeightGrams('1 medium (35g)'), 35);
    assert.equal(parseServingWeightGrams('100g'), 100);
    assert.equal(parseServingWeightGrams('1/2 cup (40g)'), 40);
    assert.equal(parseServingWeightGrams('1 glass (250ml)'), 250);
    assert.equal(parseServingWeightGrams('1 serving'), null);

    const base = {
      calories: 104,
      protein: 3.1,
      carbs: 21,
      fats: 0.8,
      micronutrients: { fiber_g: 2.8, iron_mg: 1.1, calcium_mg: 14 },
    };

    // 70g of a 35g roti => 2x
    const multGrams = calculateServingMultiplier({ amount: 70, unit: 'g', baseServingGrams: 35 });
    assert.equal(multGrams, 2);
    const scaledGrams = computeScaledNutrition(base, multGrams!);
    assert.equal(scaledGrams.calories, 208);
    assert.equal(scaledGrams.protein, 6.2);
    assert.equal(scaledGrams.carbs, 42);
    assert.equal(scaledGrams.fats, 1.6);
    assert.equal(scaledGrams.micronutrients?.iron_mg, 2.2);
    assert.equal(scaledGrams.micronutrients?.calcium_mg, 28);

    // 35000 mg of a 35g roti => 1x
    const multMg = calculateServingMultiplier({ amount: 35000, unit: 'mg', baseServingGrams: 35 });
    assert.equal(multMg, 1);

    // 1 lb of a 100g food => ~4.5359237x
    const multLb = calculateServingMultiplier({ amount: 1, unit: 'lb', baseServingGrams: 100 });
    assert.ok(multLb !== null && Math.abs(multLb - 4.5359237) < 1e-6);

    // Unknown serving weight in weight unit returns null
    assert.equal(calculateServingMultiplier({ amount: 100, unit: 'g', baseServingGrams: null }), null);

    // Serving unit passes through directly
    assert.equal(calculateServingMultiplier({ amount: 2.5, unit: 'serving', baseServingGrams: null }), 2.5);

    assert.equal(formatLoggedServingSize(200, 'g'), '200g');
    assert.equal(formatLoggedServingSize(0.5, 'lb'), '0.5 lb (226.8g)');
    assert.equal(formatLoggedServingSize(2, 'serving', '1 medium (35g)'), '1 medium (35g)');
  });
});
