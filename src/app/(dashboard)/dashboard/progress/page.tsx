'use client';

import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import {
  TrendingUp,
  Award,
  Calendar,
  RefreshCw,
  Zap,
  Activity,
} from 'lucide-react';
import { formatDate } from '@/lib/utils';
import { getCached, setCached } from '@/lib/client-cache';
import LazySection from '@/components/ui/LazySection';

const ExerciseProgressChart = dynamic(
  () => import('@/components/charts/ExerciseProgressChart'),
  {
    ssr: false,
    loading: () => <div className="h-72 w-full rounded-xl bg-slate-100 animate-pulse" />,
  }
);

const SessionProgressChart = dynamic(
  () => import('@/components/charts/SessionProgressChart'),
  {
    ssr: false,
    loading: () => <div className="h-72 w-full rounded-xl bg-slate-100 animate-pulse" />,
  }
);

interface HistoryResponse {
  recentSessions: any[];
  personalRecords: Array<{
    _id: string;
    maxWeight: number;
    bestReps: number;
    date: string;
  }>;
  progressionData: Array<{
    date: string;
    bestWeight: number;
    totalVolume: number;
  }>;
  sessionProgression: Array<{
    date: string;
    workoutName: string;
    dayName: string;
    totalVolume: number;
    completedSets: number;
    completedExercises: number;
    totalExercises: number;
    caloriesBurned: number;
    duration: number;
  }>;
  availableExercises: string[];
  activeExercise?: string;
  pagination?: {
    page: number;
    limit: number;
    hasMore: boolean;
  };
}

export default function ProgressPage() {
  const [selectedExercise, setSelectedExercise] = useState('');
  const [sessionMetric, setSessionMetric] = useState<'totalVolume' | 'completedSets' | 'caloriesBurned'>('totalVolume');
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [data, setData] = useState<HistoryResponse | null>(() => {
    const cached = getCached<HistoryResponse>('workout-history-default', 60000);
    return cached ? cached.data : null;
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const cached = getCached<HistoryResponse>('workout-history-default', 60000);
    return !cached;
  });

  const fetchHistory = async (exerciseName: string, hasCache = false, pageNum = 1) => {
    try {
      if (!hasCache && pageNum === 1) setLoading(true);
      if (pageNum > 1) setLoadingMore(true);
      const res = await fetch(
        `/api/workouts/history?exercise=${encodeURIComponent(exerciseName)}&limit=5&page=${pageNum}`
      );
      const json = await res.json();
      if (json.success) {
        if (pageNum === 1) {
          setCached(`workout-history-${exerciseName || 'default'}`, json.data);
          setData(json.data);
          if (!exerciseName && json.data.activeExercise) {
            setSelectedExercise(json.data.activeExercise);
          }
        } else {
          setData((prev) =>
            prev
              ? {
                  ...json.data,
                  recentSessions: [...prev.recentSessions, ...(json.data.recentSessions || [])],
                }
              : json.data
          );
        }
        setPage(pageNum);
      }
    } catch {
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    const cacheKey = `workout-history-${selectedExercise || 'default'}`;
    const cached = getCached<HistoryResponse>(cacheKey, 60000);
    if (cached) {
      setData(cached.data);
      setLoading(false);
      fetchHistory(selectedExercise, true);
    } else {
      fetchHistory(selectedExercise, false);
    }
  }, [selectedExercise]);

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <RefreshCw className="w-8 h-8 text-emerald-600 animate-spin" />
        <p className="text-sm text-slate-500 font-medium">Loading progression metrics...</p>
      </div>
    );
  }

  const availableExercises = data?.availableExercises || [];
  const activeExerciseLabel = selectedExercise || data?.activeExercise || 'Selected Exercise';

  return (
    <div className="space-y-6">
      {/* Overview Banner */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Progress &amp; Performance Analytics
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Track full workout sessions, progressive overload, and personal records in graph form.
            </p>
          </div>
        </div>
      </div>

      {/* Whole Workout Session Progression Graph */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Workout Session Progress
              </h2>
              <p className="text-xs text-slate-400">
                Every completed workout session recorded over time
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            {(
              [
                { key: 'totalVolume', label: 'Volume (kg)' },
                { key: 'completedSets', label: 'Sets' },
                { key: 'caloriesBurned', label: 'Calories' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSessionMetric(opt.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  sessionMetric === opt.key
                    ? 'bg-white text-emerald-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-72 w-full">
          {data?.sessionProgression && data.sessionProgression.length > 0 ? (
            <SessionProgressChart data={data.sessionProgression} metric={sessionMetric} />
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center">
              <Activity className="w-8 h-8 mb-2 text-slate-300" />
              <p className="text-sm font-semibold">No completed workout sessions yet</p>
              <p className="text-xs text-slate-400 mt-1">
                Complete a workout session and tap &quot;Finish Workout&quot; to plot your session progress graph.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Per-Exercise Progression Line Chart */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Exercise Progression — {activeExerciseLabel}
            </h2>
            <p className="text-xs text-slate-400">
              Heaviest set (kg) &amp; total exercise volume over time
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Exercise:</span>
            {availableExercises.length > 0 ? (
              <select
                value={selectedExercise || data?.activeExercise || ''}
                onChange={(e) => setSelectedExercise(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-white"
              >
                {availableExercises.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={selectedExercise}
                onChange={(e) => setSelectedExercise(e.target.value)}
                placeholder="e.g. Barbell Bench Press"
                className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-white"
              />
            )}
          </div>
        </div>

        <div className="h-72 w-full">
          {data?.progressionData && data.progressionData.length > 0 ? (
            <ExerciseProgressChart data={data.progressionData} />
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center">
              <TrendingUp className="w-8 h-8 mb-2 text-slate-300" />
              <p className="text-sm font-semibold">
                No logged sets for {activeExerciseLabel} yet
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Log completed workouts in your live session to plot your strength progression curves.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Personal Records & Session History (Lazy-loaded on viewport entry) */}
      <LazySection
        fallback={
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="h-64 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
            <div className="h-64 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
          </div>
        }
      >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Personal Records Trophy Card */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Personal Records (PRs)</h2>
              <p className="text-xs text-slate-400">All-time peak weights recorded</p>
            </div>
          </div>

          {data?.personalRecords && data.personalRecords.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {data.personalRecords.map((pr) => (
                <button
                  key={pr._id}
                  type="button"
                  onClick={() => setSelectedExercise(pr._id)}
                  className="w-full text-left py-3 flex items-center justify-between hover:bg-slate-50 rounded-lg px-2 transition"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-xs">
                      <Zap className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">{pr._id}</p>
                      <p className="text-[10px] text-slate-400">{formatDate(pr.date)}</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-sm font-extrabold text-slate-900">
                      {pr.maxWeight} kg
                    </span>
                    {pr.bestReps > 0 && (
                      <span className="text-xs text-slate-400 ml-1">× {pr.bestReps} reps</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 text-xs">
              Complete your first workout to establish your personal records.
            </div>
          )}
        </div>

        {/* Recent Session Logs */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <div className="p-2 rounded-xl bg-slate-100 text-slate-700">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Completed Workout Sessions</h2>
              <p className="text-xs text-slate-400">Historical workout completions</p>
            </div>
          </div>

          {data?.recentSessions && data.recentSessions.length > 0 ? (
            <div className="space-y-3">
              {data.recentSessions.map((s) => (
                <div
                  key={s._id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/60 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-2 h-10 rounded-full ${
                        s.isCompleted ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900">{s.workoutName}</p>
                      <p className="text-[11px] text-slate-500">
                        {s.dayName} • {formatDate(s.date)}
                        {s.exerciseCount ? ` • ${s.exerciseCount} exercises` : ''}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                      s.isCompleted
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {s.isCompleted ? 'Finished' : 'In Progress'}
                  </span>
                </div>
              ))}
              {data.pagination?.hasMore && (
                <button
                  type="button"
                  onClick={() => fetchHistory(selectedExercise, true, page + 1)}
                  disabled={loadingMore}
                  className="w-full py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
                >
                  {loadingMore ? 'Loading...' : 'Load More Sessions'}
                </button>
              )}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 text-xs">
              No completed workout logs found.
            </div>
          )}
        </div>
      </div>
      </LazySection>
    </div>
  );
}
