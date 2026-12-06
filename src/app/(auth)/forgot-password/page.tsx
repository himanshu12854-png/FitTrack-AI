'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldQuestion,
} from 'lucide-react';

function isValidPassword(password: string): boolean {
  return (
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

type Step = 'identifier' | 'answer' | 'reset' | 'unavailable' | 'success';

export default function ForgotPasswordPage() {
  const router = useRouter();

  const [step, setStep] = useState<Step>('identifier');
  const [identifier, setIdentifier] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/security-question/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not look up your account. Please try again.');
      }

      if (json.data?.hasSecurityQuestion && json.data?.question) {
        setQuestion(json.data.question);
        setStep('answer');
      } else {
        setStep('unavailable');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not look up your account. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!isValidPassword(newPassword)) {
      setError(
        'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, and a number.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          answer: answer.trim(),
          password: newPassword,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not reset your password. Please try again.');
      }
      setStep('success');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not reset your password. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const resetPasswordFieldset = (
    <>
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
        <input
          type="password"
          required
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="At least 8 chars, 1 uppercase, 1 number"
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          Confirm New Password
        </label>
        <input
          type="password"
          required
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Repeat your new password"
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>
    </>
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Reset your password</h2>
        <p className="text-xs text-slate-500 mt-1">
          {step === 'identifier' || step === 'unavailable'
            ? 'Enter the email or username you signed up with.'
            : step === 'answer'
            ? 'Answer your security question to set a new password.'
            : step === 'reset'
            ? 'Choose a new password for your account.'
            : 'Your password has been updated.'}
        </p>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-lg">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-lg">
          {notice}
        </div>
      )}

      {/* Step 1: identify the account */}
      {step === 'identifier' && (
        <form onSubmit={handleLookup} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email or Username
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                required
                minLength={3}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="alex@example.com or alex_rivera"
                autoFocus
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : (
              <>
                <span>Find My Account</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      )}

      {/* No security question on the account */}
      {step === 'unavailable' && (
        <div className="space-y-4">
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
            <div className="flex items-start gap-2.5">
              <ShieldQuestion className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-amber-900">
                  Password reset isn&apos;t available for this account
                </p>
                <p className="text-[11px] text-amber-800 mt-1 leading-relaxed">
                  No security question has been set up
                  {identifier ? <> for <span className="font-semibold">{identifier}</span></> : null},
                  so we can&apos;t verify your identity here. If you signed up with Google, you
                  can keep using that. Once you&apos;re signed in, you can add a security question
                  from Settings &rarr; Security.
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setStep('identifier');
              setIdentifier('');
            }}
            className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Try another account</span>
          </button>
        </div>
      )}

      {/* Step 2: answer the security question */}
      {step === 'answer' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (!answer.trim()) return;
            setStep('reset');
          }}
          className="space-y-4"
        >
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="flex items-start gap-2.5">
              <HelpCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-medium text-slate-400">Your security question</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{question}</p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Your Answer</label>
            <input
              type="text"
              required
              maxLength={200}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Type your answer"
              autoFocus
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Answers are not case-sensitive.
            </p>
          </div>

          <button
            type="submit"
            disabled={loading || !answer.trim()}
            className="min-h-[44px] w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : (
              <>
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setStep('identifier')}
            className="w-full text-[11px] font-semibold text-slate-400 hover:text-slate-600"
          >
            &larr; Use a different account
          </button>
        </form>
      )}

      {/* Step 3: set the new password */}
      {step === 'reset' && (
        <form onSubmit={handleReset} className="space-y-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
            <p className="text-[11px] font-medium text-slate-400">Security question</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">{question}</p>
          </div>

          {resetPasswordFieldset}

          <button
            type="submit"
            disabled={loading || !isValidPassword(newPassword) || newPassword !== confirmPassword}
            className="min-h-[44px] w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : (
              <>
                <KeyRound className="w-4 h-4" />
                <span>Set New Password</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setStep('answer')}
            className="w-full text-[11px] font-semibold text-slate-400 hover:text-slate-600"
          >
            &larr; Change my answer
          </button>
        </form>
      )}

      {/* Done */}
      {step === 'success' && (
        <div className="space-y-4 text-center">
          <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900">Password updated</p>
          <p className="text-xs text-slate-500">
            Your new password is active. You can now sign in with it — your Google sign-in
            keeps working too.
          </p>
          <button
            type="button"
            onClick={() => router.replace('/login')}
            className="min-h-[44px] w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition"
          >
            Go to Sign In
          </button>
        </div>
      )}

      {step !== 'success' && (
        <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-500">
          Remembered it?{' '}
          <Link href="/login" className="font-semibold text-emerald-700 hover:text-emerald-800">
            Back to sign in
          </Link>
        </div>
      )}
    </div>
  );
}
