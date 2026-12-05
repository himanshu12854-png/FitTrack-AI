'use client';

import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Users, Lock, Clock, CheckCircle2, XCircle, ArrowRight, RefreshCw } from 'lucide-react';
import type { LimitedCommunityPreview } from '@/lib/community-auth';

export default function JoinByInvitePage({
  params,
}: {
  params: Promise<{ inviteCode: string }>;
}) {
  const { inviteCode } = use(params);
  const router = useRouter();
  const [preview, setPreview] = useState<LimitedCommunityPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadPreview = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/chat/communities/invite/${encodeURIComponent(inviteCode)}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Invite link is invalid or disabled');
      }
      setPreview(json.data);
    } catch (err: any) {
      setError(err.message || 'Unable to load community invite');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteCode]);

  const handleAction = async (action: 'request' | 'cancel') => {
    if (!preview) return;
    try {
      setSubmitting(true);
      setError(null);
      const res = await fetch(`/api/chat/communities/${encodeURIComponent(preview.id)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/community/join/${inviteCode}`)}`);
        return;
      }
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Request failed');
      }
      await loadPreview();
    } catch (err: any) {
      setError(err.message || 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1 w-fit">
          <Lock className="w-3.5 h-3.5" />
          <span>Private Community Invite</span>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin" />
          </div>
        ) : error && !preview ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700 font-medium">
              {error}
            </div>
            <Link
              href="/dashboard/communities"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:underline"
            >
              <span>Go to Communities</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : preview ? (
          <div className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">{preview.name}</h1>
              <p className="text-sm text-slate-500 mt-1">
                {preview.description || 'Private fitness community on FitTrack AI.'}
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-xl px-3 py-2">
              <Users className="w-4 h-4 text-emerald-600" />
              <span>{preview.memberCount} member(s)</span>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                {error}
              </div>
            )}

            {preview.isMember ? (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>You are already a member of this community.</span>
                </div>
                <Link
                  href="/dashboard/chat"
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
                >
                  <span>Open Community Chat</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            ) : preview.requestStatus === 'pending' ? (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  <span>Join request pending approval from the community admin.</span>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleAction('cancel')}
                  className="w-full py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition"
                >
                  Cancel Pending Request
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {preview.requestStatus === 'rejected' && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>Your previous request was declined. You can request again after cooldown.</span>
                  </div>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleAction('request')}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition disabled:opacity-60"
                >
                  {submitting ? 'Sending Request...' : 'Request to Join'}
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
