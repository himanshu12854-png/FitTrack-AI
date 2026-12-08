'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import {
  Search,
  Users,
  Lock,
  Plus,
  Shield,
  Check,
  X,
  Link2,
  RefreshCw,
  UserMinus,
  Clock,
  MessageSquare,
  Sparkles,
  Eye,
  Bell,
  ShieldCheck,
  ArrowRightLeft,
} from 'lucide-react';
import type {
  Community,
  CommunityMember,
  JoinRequest,
  LimitedCommunityPreview,
} from '@/lib/community-auth';

export default function CommunitiesPage() {
  const [joined, setJoined] = useState<Community[]>([]);
  const [suggestions, setSuggestions] = useState<LimitedCommunityPreview[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LimitedCommunityPreview[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create community form
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);

  // Selected preview modal
  const [previewModal, setPreviewModal] = useState<LimitedCommunityPreview | null>(null);

  // Member list modal
  const [membersCommunity, setMembersCommunity] = useState<Community | null>(null);
  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  // Admin panel modal
  const [adminCommunity, setAdminCommunity] = useState<Community | null>(null);
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  const [adminMembers, setAdminMembers] = useState<CommunityMember[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [deletingCommunity, setDeletingCommunity] = useState(false);

  const { data: session } = useSession();
  const currentUserId = session?.user?.id || null;

  // Notifications modal
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      communityId: string;
      communityName: string;
      userId: string;
      userName: string;
      userUsername: string;
      createdAt: string;
    }>
  >([]);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [joinedRes, sugRes, notifRes] = await Promise.all([
        fetch('/api/chat/communities', { cache: 'no-store' }),
        fetch('/api/chat/communities/suggestions', { cache: 'no-store' }),
        fetch('/api/chat/communities/notifications', { cache: 'no-store' }),
      ]);
      const joinedJson = await joinedRes.json();
      const sugJson = await sugRes.json();
      const notifJson = await notifRes.json();
      if (joinedJson.success) setJoined(joinedJson.data.joined || []);
      if (sugJson.success) setSuggestions(sugJson.data || []);
      if (notifJson.success) setNotifications(notifJson.data.requests || []);
    } catch {
      setError('Failed to load communities');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    try {
      setSearching(true);
      setError(null);
      const res = await fetch(
        `/api/chat/communities/search?q=${encodeURIComponent(searchQuery.trim())}`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Search failed');
      setSearchResults(json.data || []);
    } catch (err: any) {
      setError(err.message || 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      setCreating(true);
      setError(null);
      const res = await fetch('/api/chat/communities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), description: newDescription.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to create community');
      setNewName('');
      setNewDescription('');
      setStatusMessage(`Created private community "${json.data.name}"`);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to create community');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinAction = async (communityId: string, action: 'request' | 'cancel') => {
    try {
      setError(null);
      const res = await fetch(`/api/chat/communities/${encodeURIComponent(communityId)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Action failed');
      setStatusMessage(
        action === 'request' ? 'Join request sent to community admin.' : 'Pending request cancelled.'
      );
      await loadAll();
      if (searchResults) {
        const refreshed = await fetch(
          `/api/chat/communities/search?q=${encodeURIComponent(searchQuery.trim())}`,
          { cache: 'no-store' }
        ).then((r) => r.json());
        if (refreshed.success) setSearchResults(refreshed.data || []);
      }
      if (previewModal && previewModal.id === communityId) {
        setPreviewModal({
          ...previewModal,
          requestStatus: action === 'request' ? 'pending' : 'cancelled',
        });
      }
    } catch (err: any) {
      setError(err.message || 'Request failed');
    }
  };

  const openMembersModal = async (community: Community) => {
    setMembersCommunity(community);
    setMembersLoading(true);
    try {
      const res = await fetch(`/api/chat/communities/${encodeURIComponent(community.id)}/members`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to load members');
      setMembers(json.data.members || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load members');
    } finally {
      setMembersLoading(false);
    }
  };

  const openAdminPanel = async (community: Community) => {
    setAdminCommunity(community);
    setAdminLoading(true);
    try {
      const [reqRes, memRes] = await Promise.all([
        fetch(`/api/chat/communities/${encodeURIComponent(community.id)}/requests`, {
          cache: 'no-store',
        }),
        fetch(`/api/chat/communities/${encodeURIComponent(community.id)}/members`, {
          cache: 'no-store',
        }),
      ]);
      const reqJson = await reqRes.json();
      const memJson = await memRes.json();
      if (reqJson.success) setPendingRequests(reqJson.data || []);
      if (memJson.success) setAdminMembers(memJson.data.members || []);
    } catch {
      setError('Failed to load admin panel');
    } finally {
      setAdminLoading(false);
    }
  };

  const handleNotificationDecision = async (
    communityId: string,
    requestId: string,
    decision: 'accepted' | 'rejected'
  ) => {
    try {
      setError(null);
      const res = await fetch(
        `/api/chat/communities/${encodeURIComponent(communityId)}/requests`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestId, decision }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to review request');
      setStatusMessage(`Join request ${decision}.`);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to review request');
    }
  };

  const handleReviewRequest = async (requestId: string, decision: 'accepted' | 'rejected') => {
    if (!adminCommunity) return;
    try {
      const res = await fetch(
        `/api/chat/communities/${encodeURIComponent(adminCommunity.id)}/requests`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestId, decision }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to review request');
      setStatusMessage(`Request ${decision}.`);
      await openAdminPanel(adminCommunity);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to review request');
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!adminCommunity) return;
    try {
      const res = await fetch(
        `/api/chat/communities/${encodeURIComponent(adminCommunity.id)}/members`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to remove member');
      setStatusMessage('Member removed.');
      await openAdminPanel(adminCommunity);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to remove member');
    }
  };

  const handleMemberRole = async (member: CommunityMember, action: 'promote' | 'transfer') => {
    if (!adminCommunity) return;
    const confirmMsg =
      action === 'transfer'
        ? `Transfer community admin to ${member.name}? You will become a regular member.`
        : `Make ${member.name} an admin of "${adminCommunity.name}"?`;
    if (!window.confirm(confirmMsg)) return;
    try {
      setError(null);
      const res = await fetch(
        `/api/chat/communities/${encodeURIComponent(adminCommunity.id)}/members/${encodeURIComponent(
          member.userId
        )}/role`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to update role');
      if (action === 'transfer') {
        setStatusMessage(`Community admin transferred to ${member.name}.`);
        setAdminCommunity(null);
        await loadAll();
      } else {
        setStatusMessage(`${member.name} is now an admin.`);
        await openAdminPanel(adminCommunity);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to update member role');
    }
  };

  const handleDeleteCommunity = async () => {
    if (!adminCommunity) return;
    if (!window.confirm(`Delete "${adminCommunity.name}" permanently? This cannot be undone.`)) {
      return;
    }
    try {
      setDeletingCommunity(true);
      setError(null);
      const res = await fetch(`/api/chat/communities/${encodeURIComponent(adminCommunity.id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to delete community');
      setStatusMessage(`Deleted community "${adminCommunity.name}".`);
      setAdminCommunity(null);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to delete community');
    } finally {
      setDeletingCommunity(false);
    }
  };

  const handleInviteControl = async (
    action: 'regenerate' | 'toggle',
    enabled?: boolean
  ) => {
    if (!adminCommunity) return;
    try {
      const res = await fetch(
        `/api/chat/communities/${encodeURIComponent(adminCommunity.id)}/invite`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(action === 'regenerate' ? { action } : { action, enabled }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to update invite');
      setAdminCommunity({
        ...adminCommunity,
        inviteCode: json.data.inviteCode ?? adminCommunity.inviteCode,
        inviteEnabled: json.data.inviteEnabled ?? adminCommunity.inviteEnabled,
      });
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to update invite link');
    }
  };

  const renderPreviewCard = (item: LimitedCommunityPreview) => (
    <div
      key={item.id}
      className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between gap-3"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">{item.name}</h3>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            <Users className="w-3.5 h-3.5" />
            {item.memberCount}
          </span>
        </div>
        <p className="text-xs text-slate-500 mt-1 line-clamp-2">
          {item.description || 'Private fitness community'}
        </p>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => setPreviewModal(item)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
        >
          <Eye className="w-3.5 h-3.5" />
          Preview
        </button>

        {item.isMember ? (
          <Link
            href="/dashboard/chat"
            className="ml-auto px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg"
          >
            Joined
          </Link>
        ) : item.requestStatus === 'pending' ? (
          <button
            type="button"
            onClick={() => handleJoinAction(item.id, 'cancel')}
            className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
          >
            <Clock className="w-3.5 h-3.5" />
            Pending (Cancel)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleJoinAction(item.id, 'request')}
            className="ml-auto px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
          >
            Join
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Lock className="w-5 h-5 text-emerald-600" />
            <span>Private Communities</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Communities are private. Search by name, browse personalized suggestions, or use an invite link to request access.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => {
              setNotificationsOpen(true);
              void fetch('/api/chat/communities/notifications', { method: 'POST' }).catch(() => {});
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl relative"
          >
            <Bell className="w-4 h-4 text-emerald-600" />
            <span>Notifications</span>
            {notifications.length > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-bold bg-emerald-600 text-white rounded-full">
                {notifications.length}
              </span>
            )}
          </button>
          <Link
            href="/dashboard/chat"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Open Community Chat</span>
          </Link>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          {statusMessage}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Search & Create */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Search className="w-4 h-4 text-emerald-600" />
            <span>Search Communities</span>
          </h2>
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by community name..."
              className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {searchResults && (
            <div className="grid grid-cols-1 gap-3 pt-2">
              {searchResults.length === 0 ? (
                <p className="text-xs text-slate-400">No matching communities found.</p>
              ) : (
                searchResults.map(renderPreviewCard)
              )}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-600" />
            <span>Create Private Community</span>
          </h2>
          <form onSubmit={handleCreateCommunity} className="space-y-3">
            <input
              type="text"
              required
              minLength={2}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Community name (e.g. 5AM Strength Club)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Short description..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
            >
              {creating ? 'Creating...' : 'Create Community'}
            </button>
          </form>
        </div>
      </div>

      {/* Your Communities */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-slate-900">Your Communities</h2>
        {loading ? (
          <div className="py-6 flex justify-center text-slate-400">
            <RefreshCw className="w-5 h-5 animate-spin" />
          </div>
        ) : joined.length === 0 ? (
          <p className="text-xs text-slate-500">
            You are not a member of any private communities yet. Request to join one below or create your own.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {joined.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-xl border border-slate-200/80 bg-slate-50 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{c.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{c.description}</p>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {c.memberCount}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openMembersModal(c)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Members
                  </button>
                  {(c.memberRole === 'admin' || c.inviteCode !== undefined) && (
                    <button
                      type="button"
                      onClick={() => openAdminPanel(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      Admin Panel
                    </button>
                  )}
                  <Link
                    href="/dashboard/chat"
                    className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Chat
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Suggested Communities */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-emerald-600" />
          <span>Suggested Communities</span>
        </h2>
        {suggestions.length === 0 ? (
          <p className="text-xs text-slate-500">No new suggestions right now.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {suggestions.map(renderPreviewCard)}
          </div>
        )}
      </div>

      {/* Notifications & Join Requests Modal */}
      {notificationsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Bell className="w-5 h-5 text-emerald-600" />
                <span>Join Request Notifications ({notifications.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No pending join requests on your communities right now.
              </p>
            ) : (
              <div className="space-y-2.5">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {n.userName}
                        {n.userUsername && (
                          <span className="text-slate-400 ml-1">@{n.userUsername}</span>
                        )}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Requested to join <span className="font-semibold text-slate-700">{n.communityName}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleNotificationDecision(n.communityId, n.id, 'accepted')
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleNotificationDecision(n.communityId, n.id, 'rejected')
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Limited Preview Modal */}
      {previewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">{previewModal.name}</h3>
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600">
              {previewModal.description || 'Private community on FitTrack AI.'}
            </p>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              <span>{previewModal.memberCount} member(s) · Private (member list &amp; chat hidden)</span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              {!previewModal.isMember && previewModal.requestStatus !== 'pending' && (
                <button
                  type="button"
                  onClick={() => handleJoinAction(previewModal.id, 'request')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
                >
                  Request to Join
                </button>
              )}
              {previewModal.requestStatus === 'pending' && (
                <button
                  type="button"
                  onClick={() => handleJoinAction(previewModal.id, 'cancel')}
                  className="px-4 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl"
                >
                  Cancel Pending Request
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Member List Modal */}
      {membersCommunity && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {membersCommunity.name} · Members
              </h3>
              <button
                type="button"
                onClick={() => setMembersCommunity(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {membersLoading ? (
              <div className="py-6 flex justify-center text-slate-400">
                <RefreshCw className="w-5 h-5 animate-spin" />
              </div>
            ) : (
              <div className="space-y-2">
                {members.map((m) => (
                  <div
                    key={m.userId}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{m.name}</span>
                      {m.username && (
                        <span className="text-slate-400 ml-1.5">@{m.username}</span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full border font-semibold ${
                        m.role === 'admin'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {m.role === 'admin' ? 'Admin' : 'Member'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Community Admin Panel Modal */}
      {adminCommunity && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Shield className="w-5 h-5 text-emerald-600" />
                <span>{adminCommunity.name} · Admin Panel</span>
              </h3>
              <button
                type="button"
                onClick={() => setAdminCommunity(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Invite Link Controls */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-emerald-600" />
                <span>Invite Link (Requires Admin Approval)</span>
              </div>
              {adminCommunity.inviteCode && (
                <div className="text-xs font-mono bg-white border border-slate-200 rounded-lg px-3 py-2 break-all">
                  {typeof window !== 'undefined' ? window.location.origin : ''}/community/join/
                  {adminCommunity.inviteCode}
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleInviteControl('regenerate')}
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                >
                  Regenerate Link
                </button>
                <button
                  type="button"
                  onClick={() => handleInviteControl('toggle', !adminCommunity.inviteEnabled)}
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                >
                  {adminCommunity.inviteEnabled ? 'Disable Invite Link' : 'Enable Invite Link'}
                </button>
              </div>
            </div>

            {/* Pending Join Requests */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-700 uppercase">
                Pending Join Requests ({pendingRequests.length})
              </h4>
              {adminLoading ? (
                <RefreshCw className="w-4 h-4 animate-spin text-slate-400" />
              ) : pendingRequests.length === 0 ? (
                <p className="text-xs text-slate-400">No pending requests.</p>
              ) : (
                pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{req.userName}</span>
                      {req.userUsername && (
                        <span className="text-slate-400 ml-1">@{req.userUsername}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleReviewRequest(req.id, 'accepted')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-semibold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewRequest(req.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-600 text-white rounded-lg font-semibold"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Member Management (all members & community admins; web-app admin stays hidden) */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-700 uppercase">
                Members ({adminMembers.length})
              </h4>
              {adminMembers.map((m) => (
                <div
                  key={m.userId}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{m.name}</span>
                    {m.username && <span className="text-slate-400 ml-1">@{m.username}</span>}
                    <span className="text-slate-400 ml-2 capitalize">({m.role})</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {m.role !== 'admin' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMemberRole(m, 'promote')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg font-semibold hover:bg-emerald-100"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Make Admin
                        </button>
                        {adminCommunity.memberRole === 'admin' &&
                          currentUserId &&
                          m.userId !== currentUserId && (
                            <button
                              type="button"
                              onClick={() => handleMemberRole(m, 'transfer')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg font-semibold hover:bg-indigo-100"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              Transfer Admin
                            </button>
                          )}
                      </>
                    )}
                    {m.role !== 'admin' && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m.userId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-rose-700 bg-rose-50 border border-rose-200 rounded-lg font-semibold hover:bg-rose-100"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Danger Zone: Delete Community */}
            <div className="pt-2 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                disabled={deletingCommunity}
                onClick={handleDeleteCommunity}
                className="px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl disabled:opacity-60"
              >
                {deletingCommunity ? 'Deleting...' : 'Delete Community'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
