'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { AtSign, CheckCircle2, RefreshCw } from 'lucide-react';

export default function UsernamePromptModal() {
  const { data: session, status, update } = useSession();
  const [needsUsername, setNeedsUsername] = useState(false);
  const [saved, setSaved] = useState(false);
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const userId = session?.user?.id;
  const sessionUsername = (session?.user as { username?: string | null } | undefined)?.username;

  useEffect(() => {
    if (saved) return;
    if (status !== 'authenticated' || !userId) return;

    if (sessionUsername) {
      setNeedsUsername(false);
      return;
    }

    let cancelled = false;
    fetch('/api/user/username', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled && json.success && !json.data?.username) {
          setNeedsUsername(true);
        } else if (!cancelled && json.success && json.data?.username) {
          setNeedsUsername(false);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [status, userId, sessionUsername, saved]);

  if (!needsUsername || saved) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const res = await fetch('/api/user/username', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data?.username) {
        throw new Error(json.error || 'Could not save username');
      }

      setSaved(true);
      setNeedsUsername(false);
      void update({ username: json.data.username }).catch(() => {});
    } catch (err: any) {
      setError(err.message || 'Could not save username');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <AtSign className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Choose your username</h3>
            <p className="text-xs text-slate-500">
              Add a unique username so friends can find and chat with you.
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
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">@</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={24}
                pattern="[a-zA-Z0-9_]+"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                placeholder="alex_rivera"
                autoFocus
                className="w-full pl-7 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              3-24 characters: lowercase letters, numbers, and underscores.
            </p>
          </div>

          <button
            type="submit"
            disabled={saving || username.length < 3}
            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Username</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
