'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

const NEVER_ASK_KEY = 'fittrack:passwordPrompt:neverAsk';
const SESSION_SKIP_KEY = 'fittrack:passwordPrompt:skippedThisSession';

function isValidPassword(password: string): boolean {
  return (
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

/**
 * Prompts Google sign-in users (who have no local password) to create one,
 * so they can also log in with email/password later.
 *
 * Shown only when the session reports `hasPassword === false`. Dismissible
 * two ways:
 *  - "Maybe later" hides it for the current browser session only; it
 *    reappears on the next login.
 *  - "Never ask again" hides it permanently for this browser.
 */
export default function CreatePasswordModal() {
  const { data: session, status, update } = useSession();
  const { toast } = useToast();

  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sessionUser = session?.user as
    | { id?: string; username?: string | null; hasPassword?: boolean }
    | undefined;

  useEffect(() => {
    if (status !== 'authenticated' || !sessionUser?.id) return;

    // Wait until the (blocking) username prompt is resolved so the two
    // modals never stack on a fresh Google sign-up.
    if (!sessionUser.username) {
      setVisible(false);
      return;
    }

    // Passwordless account (Google sign-in). When the flag is false we still
    // double-check with the API; when it is missing (token issued before
    // this feature existed) the API is the source of truth.
    if (sessionUser.hasPassword !== true) {
      let cancelled = false;
      fetch('/api/user/password', { cache: 'no-store' })
        .then((res) => res.json())
        .then((json) => {
          if (cancelled) return;
          if (json.success && json.data?.hasPassword === false) {
            try {
              if (localStorage.getItem(NEVER_ASK_KEY) === '1') return;
              if (sessionStorage.getItem(SESSION_SKIP_KEY) === '1') return;
            } catch {
              // Storage unavailable (private mode) — just show the prompt.
            }
            setVisible(true);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    setVisible(false);
  }, [status, sessionUser?.id, sessionUser?.username, sessionUser?.hasPassword]);

  if (!visible) return null;

  const dismissForSession = () => {
    try {
      sessionStorage.setItem(SESSION_SKIP_KEY, '1');
    } catch {}
    setVisible(false);
  };

  const dismissForever = () => {
    try {
      localStorage.setItem(NEVER_ASK_KEY, '1');
    } catch {}
    setVisible(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidPassword(password)) {
      setError(
        'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, and a number.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/user/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not set your password. Please try again.');
      }

      setVisible(false);
      void update({ hasPassword: true }).catch(() => {});
      toast({
        title: 'Password created',
        description:
          'You can now sign in with your email and password as well as Google.',
        variant: 'success',
      });
    } catch (err: any) {
      setError(err.message || 'Could not set your password. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Create a password</h3>
            <p className="text-xs text-slate-500">
              You signed in with Google. Add a password so you can also log in later with
              your email (<span className="font-medium text-slate-700">{session?.user?.email}</span>).
            </p>
          </div>
        </div>

        {error && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-lg">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoFocus
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="confirm-password">
              Confirm password
            </label>
            <input
              id="confirm-password"
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repeat your password"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <p className="text-[11px] text-slate-400 flex items-start gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            Must be 8+ characters with an uppercase letter, a lowercase letter, and a number.
            Your Google sign-in keeps working either way.
          </p>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                <span>Save Password</span>
              </>
            )}
          </button>
        </form>

        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={dismissForSession}
            className="text-slate-500 hover:text-slate-700 font-medium"
          >
            Maybe later
          </button>
          <button
            type="button"
            onClick={dismissForever}
            className="text-slate-400 hover:text-slate-600 font-medium"
          >
            Never ask me again
          </button>
        </div>
      </div>
    </div>
  );
}
