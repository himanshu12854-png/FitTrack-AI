'use client';

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

interface WeeklyCalorieChartProps {
  data: Array<{ date: string; totalCalories: number }>;
}

export default function WeeklyCalorieChart({ data }: WeeklyCalorieChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
        <XAxis
          dataKey="date"
          tickFormatter={(val) => {
            const parts = String(val).split('-');
            return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : val;
          }}
          interval="preserveStartEnd"
          minTickGap={20}
          stroke="#94a3b8"
          tick={{ fontSize: 10 }}
        />
        <YAxis width={40} stroke="#94a3b8" tick={{ fontSize: 10 }} />
        <Tooltip
          allowEscapeViewBox={{ x: false, y: false }}
          wrapperStyle={{ maxWidth: 'calc(100vw - 40px)', zIndex: 30, pointerEvents: 'none' }}
          formatter={(value: unknown) => [`${value} kcal`, 'Calories']}
          labelFormatter={(label) => `Date: ${label}`}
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
        <Bar dataKey="totalCalories" fill="#16a34a" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
