const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

export const MOTIVATIONAL_QUOTES: readonly string[] = [
  'Small, consistent steps every day build lasting strength.',
  'Discipline shows up on the days motivation takes a break.',
  'Fuel your body with intention and train with patience.',
  'Every logged meal and completed set moves you forward.',
  'Progress is earned one rep, one meal, and one good night of sleep at a time.',
  'Strong habits outlast intense bursts—stay steady.',
  'Focus on getting 1.0% stronger than yesterday.',
  'Recovery is part of training; respect your rest as much as your reps.',
  'Consistency beats perfection in both the kitchen and the gym.',
  'Show up for today’s workout—your future self will thank you.',
];

/**
 * Returns a motivational fitness quote that rotates deterministically every 12 hours.
 */
export function getTwelveHourMotivationalQuote(nowMs: number = Date.now()): string {
  const slot = Math.floor(nowMs / TWELVE_HOURS_MS);
  const index = ((slot % MOTIVATIONAL_QUOTES.length) + MOTIVATIONAL_QUOTES.length) % MOTIVATIONAL_QUOTES.length;
  return MOTIVATIONAL_QUOTES[index];
}

/**
 * Returns milliseconds remaining until the next 12-hour quote rotation boundary.
 */
export function getMsUntilNextQuoteChange(nowMs: number = Date.now()): number {
  const remainder = nowMs % TWELVE_HOURS_MS;
  return TWELVE_HOURS_MS - remainder;
}
