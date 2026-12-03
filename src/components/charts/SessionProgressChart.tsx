'use client';

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { formatDate } from '@/lib/utils';

interface SessionProgressChartProps {
  data: Array<{
    date: string;
    workoutName: string;
    totalVolume: number;
    completedSets: number;
    completedExercises: number;
    caloriesBurned: number;
  }>;
  metric: 'totalVolume' | 'completedSets' | 'caloriesBurned';
}

const METRIC_META = {
  totalVolume: {
    label: 'Session Volume (kg)',
    unit: 'kg',
    color: '#16a34a',
    fillId: 'sessionVolumeGrad',
  },
  completedSets: {
    label: 'Completed Sets',
    unit: ' sets',
    color: '#0284c7',
    fillId: 'sessionSetsGrad',
  },
  caloriesBurned: {
    label: 'Calories Burned (kcal)',
    unit: ' kcal',
    color: '#ea580c',
    fillId: 'sessionCalGrad',
  },
};

export default function SessionProgressChart({ data, metric }: SessionProgressChartProps) {
  const meta = METRIC_META[metric];

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id={meta.fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={meta.color} stopOpacity={0.25} />
            <stop offset="95%" stopColor={meta.color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
        <XAxis
          dataKey="date"
          tickFormatter={(val) => {
            const d = new Date(val);
            if (Number.isNaN(d.getTime())) return String(val);
            return d.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
          }}
          interval="preserveStartEnd"
          minTickGap={24}
          stroke="#94a3b8"
          tick={{ fontSize: 10 }}
        />
        <YAxis width={40} stroke="#94a3b8" tick={{ fontSize: 10 }} />
        <Tooltip
          allowEscapeViewBox={{ x: false, y: false }}
          wrapperStyle={{ maxWidth: 'calc(100vw - 40px)', zIndex: 30, pointerEvents: 'none' }}
          labelFormatter={(label, payload) => {
            const name = payload?.[0]?.payload?.workoutName;
            return `${formatDate(String(label || ''))}${name ? ` — ${name}` : ''}`;
          }}
          formatter={(value: any) => [`${value}${meta.unit}`, meta.label]}
          contentStyle={{
            backgroundColor: '#ffffff',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 4px 12px -2px rgb(0 0 0 / 0.06)',
            whiteSpace: 'normal',
            wordBreak: 'break-word',
            fontSize: '12px',
            padding: '8px 10px',
          }}
        />
        <Area
          type="monotone"
          dataKey={metric}
          name={meta.label}
          stroke={meta.color}
          strokeWidth={3}
          fill={`url(#${meta.fillId})`}
          dot={{ r: 4, fill: meta.color }}
          activeDot={{ r: 6 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
