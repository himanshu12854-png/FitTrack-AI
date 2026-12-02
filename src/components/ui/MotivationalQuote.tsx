'use client';

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  getMsUntilNextQuoteChange,
  getTwelveHourMotivationalQuote,
} from '@/lib/motivationalQuotes';

interface MotivationalQuoteProps {
  variant?: 'dark' | 'light';
  className?: string;
}

/**
 * Displays a motivating fitness quote that rotates automatically every 12 hours.
 */
export default function MotivationalQuote({
  variant = 'light',
  className = '',
}: MotivationalQuoteProps) {
  const [quote, setQuote] = useState<string>(() => getTwelveHourMotivationalQuote());

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;

    const scheduleNext = () => {
      const delay = getMsUntilNextQuoteChange();
      timeoutId = setTimeout(() => {
        setQuote(getTwelveHourMotivationalQuote());
        scheduleNext();
      }, delay + 50);
    };

    scheduleNext();

    return () => clearTimeout(timeoutId);
  }, []);

  const styles =
    variant === 'dark'
      ? 'text-emerald-300 bg-emerald-950/60 border-emerald-800/60'
      : 'text-emerald-800 bg-emerald-50/80 border-emerald-200/80';

  return (
    <div
      className={`inline-flex items-start gap-2 text-xs px-3 py-2 rounded-xl border ${styles} ${className}`}
    >
      <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-500" />
      <p className="italic leading-snug" suppressHydrationWarning>
        &ldquo;{quote}&rdquo;
      </p>
    </div>
  );
}
