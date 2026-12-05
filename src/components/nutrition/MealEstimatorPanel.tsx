'use client';

import { useState } from 'react';
import { Sparkles, Camera, AlertTriangle, CheckCircle2, Plus, RefreshCw, X } from 'lucide-react';
import type { CalculatedFoodItem, MealEstimationResult } from '@/lib/calorie-estimator';
import {
  energyToKcal,
  foodPortionToGrams,
  gramsToMacro,
  kcalToEnergy,
  macroToGrams,
  type EnergyUnit,
  type FoodPortionUnit,
  type MacroMassUnit,
} from '@/lib/units';
import type { MealType } from '@/types';

interface MealEstimatorPanelProps {
  currentDate: string;
  onLogged: () => void;
}

export default function MealEstimatorPanel({ currentDate, onLogged }: MealEstimatorPanelProps) {
  const [description, setDescription] = useState('');
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [imagePreviewName, setImagePreviewName] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MealEstimationResult | null>(null);
  const [macroUnit, setMacroUnit] = useState<MacroMassUnit>('g');
  const [energyUnit, setEnergyUnit] = useState<EnergyUnit>('kcal');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const [meta, base64] = dataUrl.split(',');
      const mimeMatch = meta?.match(/data:([^;]+);/);
      if (base64 && mimeMatch?.[1]) {
        setImageBase64(base64);
        setImageMimeType(mimeMatch[1]);
        setImagePreviewName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!description.trim() && !imageBase64) {
      setError('Enter a meal description or upload a photo.');
      return;
    }

    try {
      setAnalyzing(true);
      const res = await fetch('/api/nutrition/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: description.trim() || undefined,
          imageBase64: imageBase64 || undefined,
          imageMimeType: imageMimeType || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to analyze meal');
      }
      setResult(json.data);
    } catch (err: any) {
      setError(err.message || 'Unable to analyze meal right now.');
    } finally {
      setAnalyzing(false);
    }
  };

  const updateItem = (index: number, patch: Partial<CalculatedFoodItem>) => {
    if (!result) return;
    const updated = result.items.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item
    );
    const totals = updated.reduce(
      (acc, i) => ({
        calories: Math.round(acc.calories + (Number(i.calories) || 0)),
        protein: Math.round((acc.protein + (Number(i.protein) || 0)) * 10) / 10,
        carbs: Math.round((acc.carbs + (Number(i.carbs) || 0)) * 10) / 10,
        fats: Math.round((acc.fats + (Number(i.fats) || 0)) * 10) / 10,
      }),
      { calories: 0, protein: 0, carbs: 0, fats: 0 }
    );
    setResult({ ...result, items: updated, totals });
  };

  const updateItemPortion = (
    index: number,
    nextQuantity: number,
    nextUnit: FoodPortionUnit
  ) => {
    if (!result || !Number.isFinite(nextQuantity) || nextQuantity <= 0) return;
    const current = result.items[index];
    if (!current || current.estimatedGrams <= 0) return;
    try {
      const newGrams = foodPortionToGrams(nextQuantity, nextUnit);
      const ratio = newGrams / current.estimatedGrams;
      updateItem(index, {
        quantity: nextQuantity,
        unit: nextUnit,
        estimatedGrams: newGrams,
        calories: Math.max(0, Math.round(current.calories * ratio)),
        protein: Math.max(0, Math.round(current.protein * ratio * 10) / 10),
        carbs: Math.max(0, Math.round(current.carbs * ratio * 10) / 10),
        fats: Math.max(0, Math.round(current.fats * ratio * 10) / 10),
      });
    } catch {
      // Ignore out-of-range intermediate values while typing
    }
  };

  const handleLogAll = async () => {
    if (!result || result.items.length === 0) return;
    try {
      setLogging(true);
      setError(null);
      for (const item of result.items) {
        const res = await fetch('/api/diet/food', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: currentDate,
            mealType,
            name: item.name,
            calories: Math.max(0, Math.round(item.calories)),
            protein: Math.max(0, item.protein),
            carbs: Math.max(0, item.carbs),
            fats: Math.max(0, item.fats),
            servingSize: `${item.estimatedGrams}g (${item.quantity} ${item.unit})`,
            servingQuantity: 1,
            nutrientSource: item.source,
            isEstimate: item.source === 'AI Estimate',
          }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.error || `Failed to log ${item.name}`);
        }
      }
      setDescription('');
      setImageBase64(null);
      setImageMimeType(null);
      setImagePreviewName(null);
      setResult(null);
      onLogged();
    } catch (err: any) {
      setError(err.message || 'Failed to log items');
    } finally {
      setLogging(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>Smart Meal Estimator (DB + Atwater Verified)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Describe your meal or upload a photo. AI parses portions; calories are calculated from per-100g nutrition data.
          </p>
        </div>
        <select
          value={mealType}
          onChange={(e) => setMealType(e.target.value as MealType)}
          className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-700 self-start"
        >
          <option value="breakfast">Breakfast</option>
          <option value="lunch">Lunch</option>
          <option value="dinner">Dinner</option>
          <option value="snacks">Snacks</option>
        </select>
      </div>

      <form onSubmit={handleAnalyze} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. 150g grilled chicken breast, 1 cup steamed white rice, 1 banana"
          className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
        <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer transition">
          <Camera className="w-4 h-4" />
          <span>{imagePreviewName ? 'Photo Ready' : 'Photo'}</span>
          <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
        </label>
        {imagePreviewName && (
          <button
            type="button"
            onClick={() => {
              setImageBase64(null);
              setImageMimeType(null);
              setImagePreviewName(null);
            }}
            className="px-2 py-2 text-slate-400 hover:text-rose-600"
            title="Remove photo"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <button
          type="submit"
          disabled={analyzing}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-60 transition"
        >
          {analyzing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{analyzing ? 'Analyzing...' : 'Calculate'}</span>
        </button>
      </form>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-3 pt-2 border-t border-slate-100">
          {result.needsClarification && result.clarifyingQuestion && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{result.clarifyingQuestion}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              Total: {kcalToEnergy(result.totals.calories, energyUnit)} {energyUnit} · P{' '}
              {gramsToMacro(result.totals.protein, macroUnit)}
              {macroUnit} · C {gramsToMacro(result.totals.carbs, macroUnit)}
              {macroUnit} · F {gramsToMacro(result.totals.fats, macroUnit)}
              {macroUnit}
            </span>
            <div className="flex items-center gap-2">
              <select
                aria-label="Breakdown energy unit"
                value={energyUnit}
                onChange={(e) => setEnergyUnit(e.target.value as EnergyUnit)}
                className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5"
              >
                <option value="kcal">kcal</option>
                <option value="kj">kJ</option>
              </select>
              <select
                aria-label="Breakdown macro unit"
                value={macroUnit}
                onChange={(e) => setMacroUnit(e.target.value as MacroMassUnit)}
                className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5"
              >
                <option value="g">Macros: g</option>
                <option value="oz">Macros: oz</option>
                <option value="lb">Macros: lb</option>
                <option value="mg">Macros: mg</option>
              </select>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Confidence: {Math.round(result.overallConfidence * 100)}%
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {result.items.map((item, idx) => (
              <div
                key={`${item.name}-${idx}`}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 grid grid-cols-1 sm:grid-cols-6 gap-2 items-center text-xs"
              >
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updateItem(idx, { name: e.target.value })}
                    className="w-full font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg px-2 py-1"
                  />
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      value={item.quantity}
                      onChange={(e) =>
                        updateItemPortion(idx, parseFloat(e.target.value) || 0, item.unit)
                      }
                      className="w-16 bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs"
                    />
                    <select
                      aria-label="Portion unit"
                      value={item.unit}
                      onChange={(e) =>
                        updateItemPortion(idx, item.quantity, e.target.value as FoodPortionUnit)
                      }
                      className="bg-white border border-slate-200 rounded-lg px-1.5 py-0.5 text-xs font-semibold text-emerald-700"
                    >
                      <option value="g">g</option>
                      <option value="oz">oz</option>
                      <option value="lb">lb</option>
                      <option value="ml">ml</option>
                      <option value="cup">cup</option>
                      <option value="tbsp">tbsp</option>
                      <option value="tsp">tsp</option>
                      <option value="piece">piece</option>
                    </select>
                    <span className="text-[11px] text-slate-400">
                      ({item.estimatedGrams}g · {item.rawOrCooked} · {item.source})
                    </span>
                  </div>
                  {item.atwaterMismatch && item.mismatchNote && (
                    <div className="text-[11px] text-amber-700 mt-0.5">{item.mismatchNote}</div>
                  )}
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 block">{energyUnit}</label>
                  <input
                    type="number"
                    min="0"
                    value={kcalToEnergy(item.calories, energyUnit)}
                    onChange={(e) => {
                      try {
                        updateItem(idx, {
                          calories: energyToKcal(Number(e.target.value) || 0, energyUnit),
                        });
                      } catch {}
                    }}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block">
                    Protein ({macroUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={gramsToMacro(item.protein, macroUnit)}
                    onChange={(e) => {
                      try {
                        updateItem(idx, {
                          protein: macroToGrams(Number(e.target.value) || 0, macroUnit),
                        });
                      } catch {}
                    }}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block">
                    Carbs ({macroUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={gramsToMacro(item.carbs, macroUnit)}
                    onChange={(e) => {
                      try {
                        updateItem(idx, {
                          carbs: macroToGrams(Number(e.target.value) || 0, macroUnit),
                        });
                      } catch {}
                    }}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block">
                    Fats ({macroUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={gramsToMacro(item.fats, macroUnit)}
                    onChange={(e) => {
                      try {
                        updateItem(idx, {
                          fats: macroToGrams(Number(e.target.value) || 0, macroUnit),
                        });
                      } catch {}
                    }}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={logging}
              onClick={handleLogAll}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-60 transition"
            >
              <Plus className="w-4 h-4" />
              <span>{logging ? 'Logging...' : `Log ${result.items.length} Item(s) to ${mealType}`}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
