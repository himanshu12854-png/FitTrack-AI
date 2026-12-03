'use client';

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { formatDate } from '@/lib/utils';

interface ExerciseProgressChartProps {
  data: Array<{
    date: string;
    bestWeight: number;
    totalVolume: number;
  }>;
}

export default function ExerciseProgressChart({ data }: ExerciseProgressChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 6, left: -8, bottom: 0 }}>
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
        <YAxis yAxisId="left" width={40} stroke="#16a34a" tick={{ fontSize: 10 }} unit="kg" />
        <YAxis yAxisId="right" width={42} orientation="right" stroke="#0284c7" tick={{ fontSize: 10 }} unit="kg" />
        <Tooltip
          allowEscapeViewBox={{ x: false, y: false }}
          wrapperStyle={{ maxWidth: 'calc(100vw - 40px)', zIndex: 30, pointerEvents: 'none' }}
          labelFormatter={(label) => formatDate(String(label || ''))}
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
        <Legend wrapperStyle={{ fontSize: '12px' }} />
        <Line
          yAxisId="left"
          type="monotone"
          dataKey="bestWeight"
          name="Best Weight (kg)"
          stroke="#16a34a"
          strokeWidth={3}
          dot={{ r: 4, fill: '#16a34a' }}
          activeDot={{ r: 6 }}
        />
        <Line
          yAxisId="right"
          type="monotone"
          dataKey="totalVolume"
          name="Total Volume (kg)"
          stroke="#0284c7"
          strokeWidth={2}
          strokeDasharray="4 4"
          dot={{ r: 3, fill: '#0284c7' }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
