export type UnitSystem = 'metric' | 'imperial' | 'custom';

export type HeightUnit = 'cm' | 'mm' | 'm' | 'in' | 'ft' | 'ft_in';
export type WeightUnit = 'kg' | 'lb' | 'g' | 'oz' | 'st';
export type FoodPortionUnit = 'g' | 'oz' | 'lb' | 'ml' | 'cup' | 'tbsp' | 'tsp' | 'piece';
export type MacroMassUnit = 'g' | 'oz' | 'lb' | 'mg';
export type EnergyUnit = 'kcal' | 'kj';

export interface UnitPreferences {
  system: UnitSystem;
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
  foodUnit: FoodPortionUnit;
}

export const DEFAULT_METRIC_PREFERENCES: UnitPreferences = {
  system: 'metric',
  heightUnit: 'cm',
  weightUnit: 'kg',
  foodUnit: 'g',
};

export const DEFAULT_IMPERIAL_PREFERENCES: UnitPreferences = {
  system: 'imperial',
  heightUnit: 'ft_in',
  weightUnit: 'lb',
  foodUnit: 'oz',
};

export interface FeetInchesValue {
  feet: number;
  inches: number;
}

export const HEIGHT_LIMITS_CM = { min: 50, max: 280 } as const;
export const WEIGHT_LIMITS_KG = { min: 20, max: 450 } as const;
export const FOOD_LIMITS_G = { min: 0.1, max: 10000 } as const;

const CM_PER_INCH = 2.54;
const CM_PER_FOOT = 30.48;
const KG_PER_LB = 0.45359237;
const KG_PER_OZ = 0.028349523125;
const KG_PER_STONE = 6.35029318;

const G_PER_OZ = 28.349523125;
const G_PER_LB = 453.59237;
const ML_PER_CUP = 240;
const ML_PER_TBSP = 15;
const ML_PER_TSP = 5;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function getPresetUnitPreferences(system: 'metric' | 'imperial'): UnitPreferences {
  return system === 'imperial'
    ? { ...DEFAULT_IMPERIAL_PREFERENCES }
    : { ...DEFAULT_METRIC_PREFERENCES };
}

/**
 * Converts any supported height input to canonical centimeters (cm).
 */
export function heightToCm(
  value: number | FeetInchesValue,
  unit: HeightUnit
): number {
  let cm: number;

  if (unit === 'ft_in') {
    if (typeof value !== 'object' || value === null) {
      throw new Error('Height in ft_in requires { feet, inches }.');
    }
    const { feet, inches } = value;
    if (!Number.isFinite(feet) || !Number.isFinite(inches) || feet < 0 || inches < 0 || inches >= 12) {
      throw new Error('Invalid feet/inches height. Feet must be >= 0 and inches must be between 0 and < 12.');
    }
    cm = feet * CM_PER_FOOT + inches * CM_PER_INCH;
  } else {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new Error('Height must be a positive number.');
    }
    switch (unit) {
      case 'cm':
        cm = value;
        break;
      case 'mm':
        cm = value / 10;
        break;
      case 'm':
        cm = value * 100;
        break;
      case 'in':
        cm = value * CM_PER_INCH;
        break;
      case 'ft':
        cm = value * CM_PER_FOOT;
        break;
      default:
        throw new Error(`Unsupported height unit: ${String(unit)}`);
    }
  }

  if (cm < HEIGHT_LIMITS_CM.min || cm > HEIGHT_LIMITS_CM.max) {
    throw new Error(
      `Height must be between ${HEIGHT_LIMITS_CM.min} cm and ${HEIGHT_LIMITS_CM.max} cm.`
    );
  }

  return roundTo(cm, 2);
}

/**
 * Lenient height conversion for controlled form inputs.
 *
 * Unlike {@link heightToCm}, this does NOT enforce the 50-280 cm range so
 * in-progress keystrokes (e.g. "1" while the user is typing "180") are not
 * rejected. Returns null only when the value cannot be converted at all.
 * Final range validation should happen at submit time.
 */
export function heightToCmLoose(
  value: number | FeetInchesValue,
  unit: HeightUnit
): number | null {
  if (unit === 'ft_in') {
    if (typeof value !== 'object' || value === null) return null;
    const { feet, inches } = value;
    if (
      !Number.isFinite(feet) ||
      !Number.isFinite(inches) ||
      feet < 0 ||
      inches < 0 ||
      inches >= 12
    ) {
      return null;
    }
    return roundTo(feet * CM_PER_FOOT + inches * CM_PER_INCH, 2);
  }

  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  switch (unit) {
    case 'cm':
      return roundTo(value, 2);
    case 'mm':
      return roundTo(value / 10, 2);
    case 'm':
      return roundTo(value * 100, 2);
    case 'in':
      return roundTo(value * CM_PER_INCH, 2);
    case 'ft':
      return roundTo(value * CM_PER_FOOT, 2);
    default:
      return null;
  }
}

/**
 * Lenient weight conversion for controlled form inputs.
 *
 * Unlike {@link weightToKg}, this does NOT enforce the 20-450 kg range so
 * in-progress keystrokes (e.g. "1" while typing "150 lb") are not rejected.
 * Final range validation should happen at submit time.
 */
export function weightToKgLoose(value: number, unit: WeightUnit): number | null {
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  switch (unit) {
    case 'kg':
      return roundTo(value, 3);
    case 'lb':
      return roundTo(value * KG_PER_LB, 3);
    case 'g':
      return roundTo(value / 1000, 3);
    case 'oz':
      return roundTo(value * KG_PER_OZ, 3);
    case 'st':
      return roundTo(value * KG_PER_STONE, 3);
    default:
      return null;
  }
}

/**
 * Converts canonical centimeters (cm) to any target height unit for display.
 */
export function cmToHeight(cm: number, unit: 'ft_in'): FeetInchesValue;
export function cmToHeight(cm: number, unit: Exclude<HeightUnit, 'ft_in'>): number;
export function cmToHeight(cm: number, unit: HeightUnit): number | FeetInchesValue;
export function cmToHeight(cm: number, unit: HeightUnit): number | FeetInchesValue {
  if (!Number.isFinite(cm) || cm <= 0) {
    throw new Error('Canonical height in cm must be a positive number.');
  }

  switch (unit) {
    case 'cm':
      return roundTo(cm, 1);
    case 'mm':
      return Math.round(cm * 10);
    case 'm':
      return roundTo(cm / 100, 2);
    case 'in':
      return roundTo(cm / CM_PER_INCH, 1);
    case 'ft':
      return roundTo(cm / CM_PER_FOOT, 2);
    case 'ft_in': {
      const totalInches = Math.round(cm / CM_PER_INCH);
      const feet = Math.floor(totalInches / 12);
      const inches = totalInches % 12;
      return { feet, inches };
    }
    default:
      throw new Error(`Unsupported height unit: ${String(unit)}`);
  }
}

export function formatHeight(cm: number, unit: HeightUnit): string {
  if (!Number.isFinite(cm) || cm <= 0) return '—';
  if (unit === 'ft_in') {
    const { feet, inches } = cmToHeight(cm, 'ft_in');
    return `${feet} ft ${inches} in`;
  }
  const val = cmToHeight(cm, unit);
  return `${val} ${unit}`;
}

/**
 * Converts any supported weight input to canonical kilograms (kg).
 */
export function weightToKg(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('Weight must be a positive number.');
  }

  let kg: number;
  switch (unit) {
    case 'kg':
      kg = value;
      break;
    case 'lb':
      kg = value * KG_PER_LB;
      break;
    case 'g':
      kg = value / 1000;
      break;
    case 'oz':
      kg = value * KG_PER_OZ;
      break;
    case 'st':
      kg = value * KG_PER_STONE;
      break;
    default:
      throw new Error(`Unsupported weight unit: ${String(unit)}`);
  }

  if (kg < WEIGHT_LIMITS_KG.min || kg > WEIGHT_LIMITS_KG.max) {
    throw new Error(
      `Weight must be between ${WEIGHT_LIMITS_KG.min} kg and ${WEIGHT_LIMITS_KG.max} kg.`
    );
  }

  return roundTo(kg, 3);
}

/**
 * Converts canonical kilograms (kg) to any target weight unit for display.
 */
export function kgToWeight(kg: number, unit: WeightUnit): number {
  if (!Number.isFinite(kg) || kg <= 0) {
    throw new Error('Canonical weight in kg must be a positive number.');
  }

  switch (unit) {
    case 'kg':
      return roundTo(kg, 1);
    case 'lb':
      return roundTo(kg / KG_PER_LB, 1);
    case 'g':
      return Math.round(kg * 1000);
    case 'oz':
      return roundTo(kg / KG_PER_OZ, 1);
    case 'st':
      return roundTo(kg / KG_PER_STONE, 2);
    default:
      throw new Error(`Unsupported weight unit: ${String(unit)}`);
  }
}

export function formatWeight(kg: number, unit: WeightUnit): string {
  if (!Number.isFinite(kg) || kg <= 0) return '—';
  return `${kgToWeight(kg, unit)} ${unit}`;
}

export interface FoodConversionOptions {
  /** Density in g/ml for volume units (default 1.0 for water-like foods). */
  densityGPerMl?: number;
  /** Grams per single piece when unit is 'piece'. */
  gramsPerPiece?: number;
}

/**
 * Converts a food portion into canonical grams (g).
 */
export function foodPortionToGrams(
  quantity: number,
  unit: FoodPortionUnit,
  options: FoodConversionOptions = {}
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Food portion quantity must be a positive number.');
  }

  const density = options.densityGPerMl && options.densityGPerMl > 0 ? options.densityGPerMl : 1;
  const pieceGrams = options.gramsPerPiece && options.gramsPerPiece > 0 ? options.gramsPerPiece : 100;

  let grams: number;
  switch (unit) {
    case 'g':
      grams = quantity;
      break;
    case 'oz':
      grams = quantity * G_PER_OZ;
      break;
    case 'lb':
      grams = quantity * G_PER_LB;
      break;
    case 'ml':
      grams = quantity * density;
      break;
    case 'cup':
      grams = quantity * ML_PER_CUP * density;
      break;
    case 'tbsp':
      grams = quantity * ML_PER_TBSP * density;
      break;
    case 'tsp':
      grams = quantity * ML_PER_TSP * density;
      break;
    case 'piece':
      grams = quantity * pieceGrams;
      break;
    default:
      throw new Error(`Unsupported food portion unit: ${String(unit)}`);
  }

  if (grams < FOOD_LIMITS_G.min || grams > FOOD_LIMITS_G.max) {
    throw new Error(
      `Food portion must be between ${FOOD_LIMITS_G.min} g and ${FOOD_LIMITS_G.max} g.`
    );
  }

  return roundTo(grams, 1);
}

/**
 * Converts canonical grams (g) to a display food portion unit.
 */
export function gramsToFoodPortion(
  grams: number,
  unit: FoodPortionUnit,
  options: FoodConversionOptions = {}
): number {
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new Error('Grams must be a positive number.');
  }

  const density = options.densityGPerMl && options.densityGPerMl > 0 ? options.densityGPerMl : 1;
  const pieceGrams = options.gramsPerPiece && options.gramsPerPiece > 0 ? options.gramsPerPiece : 100;

  switch (unit) {
    case 'g':
      return roundTo(grams, 1);
    case 'oz':
      return roundTo(grams / G_PER_OZ, 2);
    case 'lb':
      return roundTo(grams / G_PER_LB, 3);
    case 'ml':
      return roundTo(grams / density, 1);
    case 'cup':
      return roundTo(grams / (ML_PER_CUP * density), 2);
    case 'tbsp':
      return roundTo(grams / (ML_PER_TBSP * density), 2);
    case 'tsp':
      return roundTo(grams / (ML_PER_TSP * density), 2);
    case 'piece':
      return roundTo(grams / pieceGrams, 2);
    default:
      throw new Error(`Unsupported food portion unit: ${String(unit)}`);
  }
}

export function formatFoodPortion(
  grams: number,
  unit: FoodPortionUnit,
  options: FoodConversionOptions = {}
): string {
  if (!Number.isFinite(grams) || grams <= 0) return '—';
  const amount = gramsToFoodPortion(grams, unit, options);
  const label = unit === 'piece' && amount !== 1 ? 'pieces' : unit;
  return `${amount} ${label}`;
}

/**
 * Converts a macronutrient amount (protein/carbs/fats) from any supported mass unit to canonical grams (g).
 */
export function macroToGrams(value: number, unit: MacroMassUnit): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Macro amount must be zero or positive.');
  }
  switch (unit) {
    case 'g':
      return roundTo(value, 2);
    case 'mg':
      return roundTo(value / 1000, 3);
    case 'oz':
      return roundTo(value * G_PER_OZ, 2);
    case 'lb':
      return roundTo(value * G_PER_LB, 2);
    default:
      throw new Error(`Unsupported macro unit: ${String(unit)}`);
  }
}

/**
 * Converts canonical grams (g) of a macronutrient to the chosen display unit.
 */
export function gramsToMacro(grams: number, unit: MacroMassUnit): number {
  if (!Number.isFinite(grams) || grams < 0) return 0;
  switch (unit) {
    case 'g':
      return roundTo(grams, 1);
    case 'mg':
      return Math.round(grams * 1000);
    case 'oz':
      return roundTo(grams / G_PER_OZ, 2);
    case 'lb':
      return roundTo(grams / G_PER_LB, 3);
    default:
      throw new Error(`Unsupported macro unit: ${String(unit)}`);
  }
}

export function energyToKcal(value: number, unit: EnergyUnit): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Energy must be zero or positive.');
  }
  return unit === 'kj' ? Math.round(value / 4.184) : Math.round(value);
}

export function kcalToEnergy(kcal: number, unit: EnergyUnit): number {
  if (!Number.isFinite(kcal) || kcal < 0) return 0;
  return unit === 'kj' ? Math.round(kcal * 4.184) : Math.round(kcal);
}
