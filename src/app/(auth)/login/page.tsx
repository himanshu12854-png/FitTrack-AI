'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { signIn } from 'next-auth/react';
import { ArrowRight, RefreshCw, CheckCircle2 } from 'lucide-react';
import GoogleSignInButton from '@/components/auth/GoogleSignInButton';
import { waitForPendingLogout } from '@/lib/client-logout';

const RATE_LIMIT_STORAGE_KEY = 'fittrack_login_rate_limit';
const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 5 * 60 * 1000;

interface RateLimitState {
  count: number;
  windowStart: number;
  lockedUntil: number | null;
}

function readRateLimit(): RateLimitState {
  if (typeof window === 'undefined') {
    return { count: 0, windowStart: Date.now(), lockedUntil: null };
  }
  try {
    const raw = window.localStorage.getItem(RATE_LIMIT_STORAGE_KEY);
    if (!raw) return { count: 0, windowStart: Date.now(), lockedUntil: null };
    const parsed = JSON.parse(raw) as RateLimitState;
    const now = Date.now();
    if (parsed.lockedUntil && parsed.lockedUntil <= now) {
      window.localStorage.removeItem(RATE_LIMIT_STORAGE_KEY);
      return { count: 0, windowStart: now, lockedUntil: null };
    }
    if (!parsed.lockedUntil && now - (parsed.windowStart || 0) > WINDOW_MS) {
      window.localStorage.removeItem(RATE_LIMIT_STORAGE_KEY);
      return { count: 0, windowStart: now, lockedUntil: null };
    }
    return parsed;
  } catch {
    return { count: 0, windowStart: Date.now(), lockedUntil: null };
  }
}

function writeRateLimit(state: RateLimitState | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!state) {
      window.localStorage.removeItem(RATE_LIMIT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage errors
  }
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const registered = searchParams.get('registered');
  const signInFailed = searchParams.get('signin') === 'failed';
  const expired = searchParams.get('expired') === '1';
  const deleted = searchParams.get('deleted') === '1';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);

  useEffect(() => {
    router.prefetch('/dashboard');
    const state = readRateLimit();
    if (state.lockedUntil && state.lockedUntil > Date.now()) {
      setLockedUntil(state.lockedUntil);
      setRemainingMs(state.lockedUntil - Date.now());
    }
  }, [router]);

  useEffect(() => {
    if (!lockedUntil) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      const diff = lockedUntil - Date.now();
      if (diff <= 0) {
        setLockedUntil(null);
        setRemainingMs(0);
        writeRateLimit(null);
        setError(null);
      } else {
        setRemainingMs(diff);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const isLocked = Boolean(lockedUntil && remainingMs > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;

    setError(null);
    setLoading(true);

    try {
      await waitForPendingLogout();
      const res = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });

      if (res?.error) {
        const errCode = String(res.error).toLowerCase();
        const isProviderThrottled =
          errCode.includes('too-many-requests') ||
          errCode.includes('too_many') ||
          errCode.includes('429') ||
          errCode.includes('ratelimit');

        if (isProviderThrottled) {
          const until = Date.now() + WINDOW_MS;
          writeRateLimit({ count: MAX_FAILED_ATTEMPTS, windowStart: Date.now(), lockedUntil: until });
          setLockedUntil(until);
          setRemainingMs(WINDOW_MS);
          return;
        }

        const current = readRateLimit();
        const now = Date.now();
        const withinWindow = now - current.windowStart <= WINDOW_MS;
        const nextCount = withinWindow ? current.count + 1 : 1;
        const nextWindowStart = withinWindow ? current.windowStart : now;

        if (nextCount >= MAX_FAILED_ATTEMPTS) {
          const until = now + WINDOW_MS;
          writeRateLimit({ count: nextCount, windowStart: nextWindowStart, lockedUntil: until });
          setLockedUntil(until);
          setRemainingMs(WINDOW_MS);
          return;
        }

        writeRateLimit({ count: nextCount, windowStart: nextWindowStart, lockedUntil: null });
        throw new Error('Invalid email or password.');
      }

      writeRateLimit(null);
      // Auth.js has already set the JWT cookie. A client-side replace avoids
      // the extra server render that router.refresh() caused after login.
      router.replace('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Sign in to FitTrack AI</h2>
        <p className="text-xs text-slate-500 mt-1">
          Access your personalized dashboard, diet log, and workout splits.
        </p>
      </div>

      {registered && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-lg flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>
            Account created! {signInFailed ? 'Please sign in with the same email and password.' : 'Please sign in with your credentials.'}
          </span>
        </div>
      )}

      {expired && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold rounded-lg">
          Your session expired. Please sign in again to continue.
        </div>
      )}

      {deleted && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-lg">
          Your account has been permanently deleted.
        </div>
      )}

      {isLocked ? (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-lg">
          Too many attempts. Try again in {formatCountdown(remainingMs)}.
        </div>
      ) : (
        error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-lg">
            {error}
          </div>
        )
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
          <input
            type="email"
            required
            disabled={isLocked || loading}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="alex@example.com"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-semibold text-slate-700">Password</label>
            <Link
              href="/forgot-password"
              className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Forgot password?
            </Link>
          </div>
          <input
            type="password"
            required
            disabled={isLocked || loading}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
          />
        </div>

        <button
          type="submit"
          disabled={loading || isLocked}
          className="min-h-[44px] w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          {loading ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <span>Sign In</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200" />
        <span className="shrink mx-3 text-[11px] font-medium text-slate-400 uppercase">or</span>
        <div className="flex-grow border-t border-slate-200" />
      </div>

      <GoogleSignInButton onError={(msg) => setError(msg)} />

      <div className="pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
        Don&apos;t have an account yet?{' '}
        <Link href="/register" className="font-semibold text-emerald-700 hover:text-emerald-800">
          Create account
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-10">
          <RefreshCw className="w-6 h-6 animate-spin text-emerald-600" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
