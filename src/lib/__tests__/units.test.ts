import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cmToHeight,
  energyToKcal,
  foodPortionToGrams,
  formatFoodPortion,
  formatHeight,
  formatWeight,
  gramsToFoodPortion,
  gramsToMacro,
  heightToCm,
  kcalToEnergy,
  kgToWeight,
  macroToGrams,
  weightToKg,
} from '../units.ts';

describe('unit conversions', () => {
  it('converts all height units to cm and back', () => {
    assert.equal(heightToCm(175, 'cm'), 175);
    assert.equal(heightToCm(1750, 'mm'), 175);
    assert.equal(heightToCm(1.75, 'm'), 175);
    assert.equal(Math.round(heightToCm(68.9, 'in')), 175);
    assert.equal(Math.round(heightToCm(5.74, 'ft')), 175);
    assert.equal(Math.round(heightToCm({ feet: 5, inches: 8 }, 'ft_in')), 173);

    assert.deepEqual(cmToHeight(172.72, 'ft_in'), { feet: 5, inches: 8 });
    assert.equal(cmToHeight(175, 'm'), 1.75);
    assert.equal(cmToHeight(175, 'mm'), 1750);
    assert.equal(formatHeight(172.72, 'ft_in'), '5 ft 8 in');
  });

  it('rejects negative or unrealistic heights', () => {
    assert.throws(() => heightToCm(-10, 'cm'));
    assert.throws(() => heightToCm(30, 'cm'));
    assert.throws(() => heightToCm(350, 'cm'));
    assert.throws(() => heightToCm({ feet: 5, inches: 12 }, 'ft_in'));
  });

  it('converts all weight units to kg and back', () => {
    assert.equal(weightToKg(70, 'kg'), 70);
    assert.equal(Math.round(weightToKg(154.32, 'lb')), 70);
    assert.equal(weightToKg(70000, 'g'), 70);
    assert.equal(Math.round(weightToKg(2469.18, 'oz')), 70);
    assert.equal(Math.round(weightToKg(11.023, 'st')), 70);

    assert.equal(kgToWeight(70, 'lb'), 154.3);
    assert.equal(kgToWeight(70, 'g'), 70000);
    assert.equal(formatWeight(70, 'kg'), '70 kg');
  });

  it('rejects negative or unrealistic weights', () => {
    assert.throws(() => weightToKg(0, 'kg'));
    assert.throws(() => weightToKg(-5, 'lb'));
    assert.throws(() => weightToKg(5, 'kg'));
    assert.throws(() => weightToKg(600, 'kg'));
  });

  it('converts food portion units to grams and back', () => {
    assert.equal(foodPortionToGrams(150, 'g'), 150);
    assert.equal(Math.round(foodPortionToGrams(1, 'oz')), 28);
    assert.equal(Math.round(foodPortionToGrams(1, 'lb')), 454);
    assert.equal(foodPortionToGrams(250, 'ml'), 250);
    assert.equal(foodPortionToGrams(1, 'cup'), 240);
    assert.equal(foodPortionToGrams(2, 'tbsp'), 30);
    assert.equal(foodPortionToGrams(3, 'tsp'), 15);
    assert.equal(foodPortionToGrams(2, 'piece', { gramsPerPiece: 50 }), 100);

    assert.equal(gramsToFoodPortion(240, 'cup'), 1);
    assert.equal(formatFoodPortion(100, 'piece', { gramsPerPiece: 50 }), '2 pieces');
  });

  it('rejects invalid food portions', () => {
    assert.throws(() => foodPortionToGrams(0, 'g'));
    assert.throws(() => foodPortionToGrams(-20, 'oz'));
    assert.throws(() => foodPortionToGrams(20000, 'g'));
  });

  it('converts macro mass units (g, oz, lb, mg) and energy units (kcal, kj)', () => {
    assert.equal(Math.round(macroToGrams(1, 'oz')), 28);
    assert.equal(Math.round(macroToGrams(1, 'lb')), 454);
    assert.equal(macroToGrams(500, 'mg'), 0.5);
    assert.equal(gramsToMacro(28.35, 'oz'), 1);
    assert.equal(gramsToMacro(453.6, 'lb'), 1);

    assert.equal(energyToKcal(418.4, 'kj'), 100);
    assert.equal(kcalToEnergy(100, 'kj'), 418);
  });
});
