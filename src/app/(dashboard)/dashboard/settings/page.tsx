'use client';

import { useEffect, useState } from 'react';
import { Settings, Lock, Globe, Save, CheckCircle2, RefreshCw, Trash2, AlertTriangle, ShieldQuestion } from 'lucide-react';
import { signOut, useSession } from 'next-auth/react';

export default function SettingsPage() {
  const { data: session, update: updateSession } = useSession();
  const [name, setName] = useState(session?.user?.name || '');
  const [username, setUsername] = useState(
    (session?.user as { username?: string | null } | undefined)?.username || ''
  );

  useEffect(() => {
    if (session?.user?.name && !name) {
      setName(session.user.name);
    }
    const sessionUsername = (session?.user as { username?: string | null } | undefined)?.username;
    if (sessionUsername) {
      setUsername(sessionUsername);
      return;
    }
    fetch('/api/user/username', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data?.username) {
          setUsername(json.data.username);
        }
      })
      .catch(() => {});
    fetch('/api/user/profile', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data?.profile?.timezone) {
          setTimezone(json.data.profile.timezone);
        }
      })
      .catch(() => {});
  }, [session?.user]);
  const [timezone, setTimezone] = useState('UTC');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [hasPassword, setHasPassword] = useState<boolean>(
    (session?.user as { hasPassword?: boolean } | undefined)?.hasPassword ?? true
  );

  // Security question (recovery) state
  const [securityQuestion, setSecurityQuestion] = useState<string | null>(null);
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [securityCurrentPassword, setSecurityCurrentPassword] = useState('');
  const [savingSecurity, setSavingSecurity] = useState(false);
  const [securityMessage, setSecurityMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    // Confirm against the database (also covers tokens issued before the
    // hasPassword flag existed).
    fetch('/api/user/password', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && typeof json.data?.hasPassword === 'boolean') {
          setHasPassword(json.data.hasPassword);
        }
      })
      .catch(() => {});
    fetch('/api/user/security-question', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && typeof json.data?.question === 'string') {
          setSecurityQuestion(json.data.question);
        }
      })
      .catch(() => {});
  }, []);

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);

    if (deleteConfirmText.trim() !== 'DELETE') {
      setDeleteError('Please type DELETE to confirm.');
      return;
    }
    if (!deletePassword) {
      setDeleteError('Please enter your current password.');
      return;
    }

    try {
      setDeletingAccount(true);
      const res = await fetch('/api/user/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: deletePassword,
          confirmation: 'DELETE',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Unable to delete account.');
      }
      await signOut({ callbackUrl: '/login?deleted=1' });
    } catch (err: any) {
      setDeleteError(err.message || 'Unable to delete account right now.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (newPassword && newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: 'New passwords do not match' });
      return;
    }

    try {
      setSaving(true);
      const res = await fetch('/api/user/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name || undefined,
          timezone,
          currentPassword: currentPassword || undefined,
          newPassword: newPassword || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update settings');

      setMessage({ type: 'success', text: 'Account settings updated successfully!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (newPassword && !hasPassword) {
        setHasPassword(true);
        void updateSession({ hasPassword: true }).catch(() => {});
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Error updating settings' });
    } finally {
      setSaving(false);
    }
  };

  const handleSecurityQuestionSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityMessage(null);

    if (newQuestion.trim().length < 10) {
      setSecurityMessage({
        type: 'error',
        text: 'The question must be at least 10 characters.',
      });
      return;
    }
    if (newAnswer.trim().length < 2) {
      setSecurityMessage({
        type: 'error',
        text: 'The answer must be at least 2 characters.',
      });
      return;
    }
    if (securityQuestion && hasPassword && !securityCurrentPassword) {
      setSecurityMessage({
        type: 'error',
        text: 'Enter your current password to replace your existing security question.',
      });
      return;
    }

    try {
      setSavingSecurity(true);
      const res = await fetch('/api/user/security-question', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: newQuestion.trim(),
          answer: newAnswer.trim(),
          currentPassword: securityCurrentPassword || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to save security question');
      }

      setSecurityQuestion(json.data?.question ?? newQuestion.trim());
      setNewQuestion('');
      setNewAnswer('');
      setSecurityCurrentPassword('');
      setSecurityMessage({
        type: 'success',
        text: 'Security question saved. You can now use it to reset your password.',
      });
    } catch (err: any) {
      setSecurityMessage({ type: 'error', text: err.message || 'Failed to save security question' });
    } finally {
      setSavingSecurity(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Account Settings</h1>
        <p className="text-xs text-slate-500 mt-1">
          Manage your account credentials, regional timezone, and personal preferences.
        </p>
      </div>

      {message && (
        <div
          className={`p-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 ${
            message.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border border-rose-200 text-rose-800'
          }`}
        >
          {message.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-600" />}
          <span>{message.text}</span>
        </div>
      )}

      <form onSubmit={handleUpdate} className="space-y-6">
        {/* Personal Details */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900">Personal Information</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={session?.user?.name || 'Your Name'}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <input
                type="email"
                disabled
                value={session?.user?.email || ''}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-500 cursor-not-allowed"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Email address is permanently linked to your account.
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
              <input
                type="text"
                disabled
                value={username ? `@${username}` : 'Not set'}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-600 font-medium cursor-not-allowed"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Your unique handle used for searching and chat.
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Timezone</label>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full sm:w-1/2 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
            >
              <option value="UTC">UTC (Coordinated Universal Time)</option>
              <option value="America/New_York">Eastern Time (US & Canada)</option>
              <option value="America/Chicago">Central Time (US & Canada)</option>
              <option value="America/Denver">Mountain Time (US & Canada)</option>
              <option value="America/Los_Angeles">Pacific Time (US & Canada)</option>
              <option value="Europe/London">London (GMT / BST)</option>
              <option value="Europe/Paris">Paris, Berlin, Rome (CET)</option>
              <option value="Asia/Tokyo">Tokyo (JST)</option>
              <option value="Asia/Kolkata">India Standard Time (IST)</option>
              <option value="Australia/Sydney">Sydney (AEST)</option>
            </select>
          </div>
        </div>

        {/* Change Password */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-600" />
            <span>{hasPassword ? 'Security & Password' : 'Set a Password'}</span>
          </h2>
          <p className="text-xs text-slate-400">
            {hasPassword
              ? 'Leave blank if you do not want to change your password.'
              : 'You signed up with Google, so no password is set yet. Create one to also sign in with your email and password.'}
          </p>

          <div className="space-y-3 max-w-md">
            {hasPassword && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {hasPassword ? 'New Password' : 'Password'}
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 chars, 1 uppercase, 1 number"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {hasPassword ? 'Confirm New Password' : 'Confirm Password'}
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition shadow-xs disabled:opacity-50"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Updating...' : 'Save Settings'}</span>
          </button>
        </div>
      </form>

      {/* Security Question (recovery) */}
      <form
        onSubmit={handleSecurityQuestionSave}
        className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4"
      >
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ShieldQuestion className="w-4 h-4 text-emerald-600" />
          <span>Security Question</span>
        </h2>
        <p className="text-xs text-slate-400">
          {securityQuestion
            ? 'Your security question is set. You can replace it below — you will need your current password.'
            : 'Pick your own question and answer. If you ever forget your password, you can reset it by answering this on the "Forgot password" page.'}
        </p>

        {securityQuestion && (
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
            <p className="text-[11px] font-medium text-slate-400">Current question</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">{securityQuestion}</p>
          </div>
        )}

        {securityMessage && (
          <div
            className={`p-2.5 text-xs font-medium rounded-lg border ${
              securityMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {securityMessage.text}
          </div>
        )}

        <div className="space-y-3 max-w-md">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {securityQuestion ? 'New Question' : 'Your Question'}
            </label>
            <input
              type="text"
              required
              minLength={10}
              maxLength={200}
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="e.g. What was the name of your first pet?"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Your Answer
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
              placeholder="Case does not matter"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Stored securely (hashed). Anyone with the answer can reset your password, so pick
              something only you know.
            </p>
          </div>

          {securityQuestion && hasPassword && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Current Password
              </label>
              <input
                type="password"
                value={securityCurrentPassword}
                onChange={(e) => setSecurityCurrentPassword(e.target.value)}
                placeholder="Required to replace your question"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSecurity}
            className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition shadow-xs disabled:opacity-50"
          >
            {savingSecurity ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{savingSecurity ? 'Saving...' : securityQuestion ? 'Replace Question' : 'Save Question'}</span>
          </button>
        </div>
      </form>

      {/* Danger Zone */}
      <div className="bg-white rounded-2xl p-6 border border-rose-200 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-rose-700">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <h2 className="text-base font-bold">Danger Zone</h2>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          Permanently delete your FitTrack AI account, including your profile, food logs, workout
          history, and AI conversations. This action cannot be undone.
        </p>
        <button
          type="button"
          onClick={() => {
            setDeleteModalOpen(true);
            setDeleteError(null);
            setDeletePassword('');
            setDeleteConfirmText('');
          }}
          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold transition"
        >
          <Trash2 className="w-4 h-4" />
          <span>Delete My Account</span>
        </button>
      </div>

      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 id="delete-account-title" className="text-base font-bold">
                Delete your account?
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              This permanently removes your account and all personal fitness data. Enter your
              password and type <span className="font-bold text-slate-900">DELETE</span> to confirm.
            </p>

            {deleteError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {deleteError}
              </div>
            )}

            <form onSubmit={handleDeleteAccount} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Type DELETE to confirm
                </label>
                <input
                  type="text"
                  required
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingAccount}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {deletingAccount ? 'Deleting...' : 'Permanently Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
