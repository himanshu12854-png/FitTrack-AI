'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import {
  Activity,
  ArrowLeft,
  Ban,
  Flame,
  Hash,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Scale,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Target,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';

interface ChatUser {
  id: string;
  name: string;
  username?: string | null;
  image?: string | null;
  lastMessage?: string;
  lastMessageAt?: string | null;
  unreadCount?: number;
  isBlockedByMe?: boolean;
}

interface PeerMessage {
  id: string;
  roomId?: string;
  communityId?: string;
  senderId: string;
  senderName: string;
  senderUsername?: string;
  content: string;
  createdAt: string;
  status?: 'sending' | 'failed' | 'sent';
}

interface Community {
  id: string;
  name: string;
  description: string;
  createdBy: string;
  memberCount: number;
  isMember: boolean;
  lastMessage: string;
  lastMessageAt: string;
  createdAt: string;
}

interface PublicFitnessProfile {
  id: string;
  name: string;
  username: string | null;
  role: 'user' | 'admin';
  viewerIsAdmin: boolean;
  image: string | null;
  age: number | null;
  gender: string | null;
  height: number | null;
  weight: number | null;
  activityLevel: string | null;
  fitnessGoal: string | null;
  dailyCalorieTarget: number | null;
  proteinTarget: number | null;
  carbsTarget: number | null;
  fatsTarget: number | null;
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
}

function formatCompactTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatEnumLabel(val: string | null | undefined): string {
  if (!val) return 'Not set';
  return val
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function ChatListSkeleton() {
  return (
    <div className="p-3 space-y-2.5" aria-label="Loading chats">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="flex items-center gap-3 p-2 animate-pulse">
          <div className="w-9 h-9 rounded-full bg-slate-200 shrink-0" />
          <div className="flex-1 space-y-1.5 min-w-0">
            <div className="h-3.5 bg-slate-200 rounded w-1/2" />
            <div className="h-3 bg-slate-100 rounded w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

function MessagesSkeleton() {
  return (
    <div className="space-y-3 p-2" aria-label="Loading messages">
      <div className="flex justify-start">
        <div className="h-12 w-48 rounded-2xl bg-slate-200/80 animate-pulse" />
      </div>
      <div className="flex justify-end">
        <div className="h-10 w-40 rounded-2xl bg-emerald-100 animate-pulse" />
      </div>
      <div className="flex justify-start">
        <div className="h-14 w-56 rounded-2xl bg-slate-200/80 animate-pulse" />
      </div>
    </div>
  );
}

export default function CommunityChatPage() {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id || '';

  const [activeTab, setActiveTab] = useState<'chats' | 'communities'>('chats');
  const [mobileShowThread, setMobileShowThread] = useState(false);

  // Direct chat state
  const PAGE_SIZE = 10;
  const [historyUsers, setHistoryUsers] = useState<ChatUser[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ChatUser[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [selectedUser, setSelectedUser] = useState<ChatUser | null>(null);
  const [isBlockedByMe, setIsBlockedByMe] = useState(false);
  const [hasBlockedMe, setHasBlockedMe] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);

  // Communities state
  const [joinedCommunities, setJoinedCommunities] = useState<Community[]>([]);
  const [discoverCommunities, setDiscoverCommunities] = useState<Community[]>([]);
  const [communitiesLoading, setCommunitiesLoading] = useState(true);
  const [selectedCommunity, setSelectedCommunity] = useState<Community | null>(null);
  const [showCreateCommunity, setShowCreateCommunity] = useState(false);
  const [newCommName, setNewCommName] = useState('');
  const [newCommDesc, setNewCommDesc] = useState('');
  const [creatingComm, setCreatingComm] = useState(false);

  // Shared thread state
  const [messages, setMessages] = useState<PeerMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [communitiesError, setCommunitiesError] = useState<string | null>(null);
  const [threadError, setThreadError] = useState<string | null>(null);

  // Public Fitness Profile modal state
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [viewedProfile, setViewedProfile] = useState<PublicFitnessProfile | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const roomVersionRef = useRef<number | null>(null);
  const lastMessageAtRef = useRef<string | null>(null);
  const resetBackoffRef = useRef<(() => void) | null>(null);
  const threadCacheRef = useRef<
    Map<string, { messages: PeerMessage[]; version: number | null; lastMessageAt: string | null }>
  >(new Map());

  const loadChatHistory = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) {
        setHistoryLoading(true);
        setHistoryError(null);
      }
      const res = await fetchWithTimeout(`/api/chat/users?limit=${PAGE_SIZE}&offset=0`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setHistoryError(null);
      setHistoryUsers((prev) => {
        const loadedCount = Math.max(PAGE_SIZE, prev.length);
        if (loadedCount <= PAGE_SIZE || showSpinner) {
          return json.data;
        }
        // Refresh first page while preserving additional scrolled items
        const freshIds = new Set(json.data.map((u: ChatUser) => u.id));
        return [...json.data, ...prev.filter((u) => !freshIds.has(u.id))];
      });
      setHistoryHasMore((prevHasMore) =>
        showSpinner ? Boolean(json.hasMore) : prevHasMore || Boolean(json.hasMore)
      );
      setSelectedUser((prev) => {
        if (!prev) return null;
        const refreshed = json.data.find((u: ChatUser) => u.id === prev.id);
        return refreshed || prev;
      });
    } catch (err) {
      if (showSpinner && process.env.NODE_ENV === 'development') {
        console.warn('loadChatHistory failed:', err);
      }
      if (showSpinner) {
        setHistoryError('Unable to load your chats right now.');
      }
    } finally {
      if (showSpinner) setHistoryLoading(false);
    }
  }, []);

  const loadMoreHistory = useCallback(async () => {
    if (historyLoadingMore || !historyHasMore) return;
    setHistoryLoadingMore(true);
    try {
      const res = await fetch(
        `/api/chat/users?limit=${PAGE_SIZE}&offset=${historyUsers.length}`
      );
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setHistoryUsers((prev) => {
          const existingIds = new Set(prev.map((u) => u.id));
          const next = json.data.filter((u: ChatUser) => !existingIds.has(u.id));
          return [...prev, ...next];
        });
        setHistoryHasMore(Boolean(json.hasMore));
      }
    } catch {
      // Ignore transient scroll error
    } finally {
      setHistoryLoadingMore(false);
    }
  }, [historyLoadingMore, historyHasMore, historyUsers.length]);

  const loadCommunities = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) {
        setCommunitiesLoading(true);
        setCommunitiesError(null);
      }
      const res = await fetchWithTimeout('/api/chat/communities');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setCommunitiesError(null);
      setJoinedCommunities(json.data.joined || []);
      setDiscoverCommunities(json.data.discover || []);
      setSelectedCommunity((prev) => {
        if (!prev) return null;
        const refreshed = (json.data.joined || []).find((c: Community) => c.id === prev.id);
        return refreshed || null;
      });
    } catch (err) {
      if (showSpinner && process.env.NODE_ENV === 'development') {
        console.warn('loadCommunities failed:', err);
      }
      if (showSpinner) {
        setCommunitiesError('Unable to load communities right now.');
      }
    } finally {
      if (showSpinner) setCommunitiesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChatHistory(true);
    void loadCommunities(true);

    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadChatHistory(false);
      void loadCommunities(false);
    };

    const interval = setInterval(tick, 10_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadChatHistory, loadCommunities]);

  // Search users by username (first 10, then scroll for more)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchHasMore(false);
      setSearchLoading(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await fetch(
          `/api/chat/users/search?q=${encodeURIComponent(q)}&limit=${PAGE_SIZE}&offset=0`
        );
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setSearchResults(json.data);
          setSearchHasMore(Boolean(json.hasMore));
        }
      } catch {
        setSearchResults([]);
        setSearchHasMore(false);
      } finally {
        setSearchLoading(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadMoreSearch = useCallback(async () => {
    const q = searchQuery.trim();
    if (!q || searchLoadingMore || !searchHasMore) return;
    setSearchLoadingMore(true);
    try {
      const res = await fetch(
        `/api/chat/users/search?q=${encodeURIComponent(q)}&limit=${PAGE_SIZE}&offset=${searchResults.length}`
      );
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setSearchResults((prev) => {
          const existingIds = new Set(prev.map((u) => u.id));
          const next = json.data.filter((u: ChatUser) => !existingIds.has(u.id));
          return [...prev, ...next];
        });
        setSearchHasMore(Boolean(json.hasMore));
      }
    } catch {
      // Ignore transient scroll error
    } finally {
      setSearchLoadingMore(false);
    }
  }, [searchQuery, searchLoadingMore, searchHasMore, searchResults.length]);

  const handleChatsScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) {
      if (searchQuery.trim().length > 0) {
        void loadMoreSearch();
      } else {
        void loadMoreHistory();
      }
    }
  };

  const fetchPeerMessages = useCallback(async (peerId: string, showLoader = false): Promise<boolean> => {
    try {
      if (showLoader) {
        setMessagesLoading(true);
        setThreadError(null);
      }

      const params = new URLSearchParams({ peerId });
      if (!showLoader) {
        if (lastMessageAtRef.current) params.set('since', lastMessageAtRef.current);
        if (roomVersionRef.current !== null) params.set('version', String(roomVersionRef.current));
      }

      const res = await fetchWithTimeout(`/api/chat/messages?${params.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }

      setIsBlockedByMe(Boolean(json.data.isBlockedByMe));
      setHasBlockedMe(Boolean(json.data.hasBlockedMe));
      setThreadError(null);
      setError(null);

      if (typeof json.data.version === 'number') {
        roomVersionRef.current = json.data.version;
      }

      if (json.data.unchanged) {
        return false;
      }

      const rawList = Array.isArray(json.data.messages) ? json.data.messages : [];
      const serverMessages: PeerMessage[] = rawList.map((m: PeerMessage) => ({
        ...m,
        status: 'sent' as const,
      }));

      if (serverMessages.length > 0) {
        lastMessageAtRef.current = serverMessages[serverMessages.length - 1].createdAt;
      }

      setMessages((prev) => {
        const byId = new Map<string, PeerMessage>();
        for (const m of prev) {
          if (showLoader && m.status === 'sent') continue;
          byId.set(m.id, m);
        }
        for (const m of serverMessages) {
          byId.set(m.id, m);
        }
        const next = Array.from(byId.values()).sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
        threadCacheRef.current.set(`peer:${peerId}`, {
          messages: next,
          version: roomVersionRef.current,
          lastMessageAt: lastMessageAtRef.current,
        });
        return next;
      });

      setHistoryUsers((prev) =>
        prev.map((u) => (u.id === peerId ? { ...u, unreadCount: 0 } : u))
      );
      return serverMessages.length > 0;
    } catch (err) {
      if (showLoader && process.env.NODE_ENV === 'development') {
        console.warn('fetchPeerMessages failed:', err);
      }
      if (showLoader) setThreadError('Unable to load messages right now.');
      return false;
    } finally {
      if (showLoader) setMessagesLoading(false);
    }
  }, []);

  const fetchCommunityMessages = useCallback(async (communityId: string, showLoader = false): Promise<boolean> => {
    try {
      if (showLoader) {
        setMessagesLoading(true);
        setThreadError(null);
      }

      const params = new URLSearchParams();
      if (!showLoader) {
        if (lastMessageAtRef.current) params.set('since', lastMessageAtRef.current);
        if (roomVersionRef.current !== null) params.set('version', String(roomVersionRef.current));
      }
      const qs = params.toString();

      const res = await fetchWithTimeout(
        `/api/chat/communities/${encodeURIComponent(communityId)}/messages${qs ? `?${qs}` : ''}`
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }

      setThreadError(null);
      setError(null);

      if (typeof json.data.version === 'number') {
        roomVersionRef.current = json.data.version;
      }

      if (json.data.unchanged) {
        return false;
      }

      const rawList = Array.isArray(json.data.messages) ? json.data.messages : [];
      const serverMessages: PeerMessage[] = rawList.map((m: PeerMessage) => ({
        ...m,
        status: 'sent' as const,
      }));

      if (serverMessages.length > 0) {
        lastMessageAtRef.current = serverMessages[serverMessages.length - 1].createdAt;
      }

      setMessages((prev) => {
        const byId = new Map<string, PeerMessage>();
        for (const m of prev) {
          if (showLoader && m.status === 'sent') continue;
          byId.set(m.id, m);
        }
        for (const m of serverMessages) {
          byId.set(m.id, m);
        }
        const next = Array.from(byId.values()).sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
        threadCacheRef.current.set(`comm:${communityId}`, {
          messages: next,
          version: roomVersionRef.current,
          lastMessageAt: lastMessageAtRef.current,
        });
        return next;
      });

      return serverMessages.length > 0;
    } catch (err) {
      if (showLoader && process.env.NODE_ENV === 'development') {
        console.warn('fetchCommunityMessages failed:', err);
      }
      if (showLoader) setThreadError('Unable to load community messages right now.');
      return false;
    } finally {
      if (showLoader) setMessagesLoading(false);
    }
  }, []);

  // Adaptive polling for active thread: 1s active -> 3s -> 6s idle, pauses when hidden
  useEffect(() => {
    const isPeer = activeTab === 'chats' && Boolean(selectedUser?.id);
    const isComm = activeTab === 'communities' && Boolean(selectedCommunity?.id);
    if (!isPeer && !isComm) return;

    const cacheKey = isPeer
      ? `peer:${selectedUser!.id}`
      : `comm:${selectedCommunity!.id}`;
    const cached = threadCacheRef.current.get(cacheKey);
    if (cached) {
      setMessages(cached.messages);
      roomVersionRef.current = cached.version;
      lastMessageAtRef.current = cached.lastMessageAt;
    } else {
      setMessages([]);
      roomVersionRef.current = null;
      lastMessageAtRef.current = null;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let idleCount = 0;

    const getDelayMs = () => {
      if (idleCount >= 10) return 6000;
      if (idleCount >= 5) return 3000;
      return 1000;
    };

    const runPoll = async (isInitial = false) => {
      if (cancelled) return;
      if (!isInitial && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      const showInitialLoader = isInitial && !cached;
      const hasNew = isPeer
        ? await fetchPeerMessages(selectedUser!.id, showInitialLoader)
        : await fetchCommunityMessages(selectedCommunity!.id, showInitialLoader);

      if (cancelled) return;
      if (hasNew || isInitial) {
        idleCount = 0;
      } else {
        idleCount += 1;
      }

      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        timer = setTimeout(() => void runPoll(false), getDelayMs());
      }
    };

    resetBackoffRef.current = () => {
      idleCount = 0;
      if (timer) clearTimeout(timer);
      if (!cancelled && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
        timer = setTimeout(() => void runPoll(false), 1000);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        idleCount = 0;
        if (timer) clearTimeout(timer);
        void runPoll(false);
      } else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    void runPoll(true);

    return () => {
      cancelled = true;
      resetBackoffRef.current = null;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeTab, selectedUser?.id, selectedCommunity?.id, fetchPeerMessages, fetchCommunityMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedUser?.id, selectedCommunity?.id]);

  const openUserProfile = async (userId: string) => {
    setProfileModalOpen(true);
    setProfileLoading(true);
    setViewedProfile(null);
    try {
      const res = await fetch(`/api/chat/users/${encodeURIComponent(userId)}/profile`);
      const json = await res.json();
      if (json.success && json.data) {
        setViewedProfile(json.data);
      }
    } catch {
      // Handled by empty state
    } finally {
      setProfileLoading(false);
    }
  };

  const handleToggleBlock = async (targetUserId: string, currentlyBlocked: boolean) => {
    setBlockBusy(true);
    try {
      const action = currentlyBlocked ? 'unblock' : 'block';
      const res = await fetch('/api/chat/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, action }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not update block status');
      }

      const nowBlocked = Boolean(json.data?.isBlockedByMe);
      if (selectedUser?.id === targetUserId) {
        setIsBlockedByMe(nowBlocked);
      }
      if (viewedProfile?.id === targetUserId) {
        setViewedProfile((prev) => (prev ? { ...prev, isBlockedByMe: nowBlocked } : prev));
      }
      setHistoryUsers((prev) =>
        prev.map((u) => (u.id === targetUserId ? { ...u, isBlockedByMe: nowBlocked } : u))
      );
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to update block status');
    } finally {
      setBlockBusy(false);
    }
  };

  const handleToggleAdmin = async (targetUserId: string, currentlyAdmin: boolean) => {
    setAdminBusy(true);
    try {
      const res = await fetch(`/api/chat/users/${encodeURIComponent(targetUserId)}/admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ makeAdmin: !currentlyAdmin }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not update admin role');
      }
      const nextRole = json.data?.role === 'admin' ? 'admin' : 'user';
      setViewedProfile((prev) => (prev ? { ...prev, role: nextRole } : prev));
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to update admin role');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminDeleteUser = async (targetUserId: string, targetName: string) => {
    const confirmed = window.confirm(
      `Permanently delete ${targetName}'s account and all their data? This cannot be undone.`
    );
    if (!confirmed) return;

    setAdminBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(targetUserId)}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not delete account');
      }

      setHistoryUsers((prev) => prev.filter((u) => u.id !== targetUserId));
      setSearchResults((prev) => prev.filter((u) => u.id !== targetUserId));
      if (selectedUser?.id === targetUserId) {
        setSelectedUser(null);
        setMessages([]);
        setMobileShowThread(false);
      }
      setProfileModalOpen(false);
      setViewedProfile(null);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Unable to delete user account.');
    } finally {
      setAdminBusy(false);
    }
  };

  const selectUserForChat = (user: ChatUser) => {
    setActiveTab('chats');
    setSelectedCommunity(null);
    setSelectedUser(user);
    setIsBlockedByMe(Boolean(user.isBlockedByMe));
    setHasBlockedMe(false);
    setMobileShowThread(true);
    setSearchQuery('');
    setSearchResults([]);
    setHistoryUsers((prev) => {
      if (prev.some((u) => u.id === user.id)) return prev;
      return [user, ...prev];
    });
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommName.trim()) return;
    setCreatingComm(true);
    try {
      const res = await fetch('/api/chat/communities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newCommName.trim(),
          description: newCommDesc.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Could not create community');
      }
      const created: Community = json.data;
      setJoinedCommunities((prev) => [created, ...prev]);
      setSelectedCommunity(created);
      setSelectedUser(null);
      setActiveTab('communities');
      setMobileShowThread(true);
      setShowCreateCommunity(false);
      setNewCommName('');
      setNewCommDesc('');
    } catch (err: any) {
      setError(err.message || 'Could not create community');
    } finally {
      setCreatingComm(false);
    }
  };

  const handleJoinOrLeaveCommunity = async (community: Community, action: 'join' | 'leave') => {
    try {
      const res = await fetch(`/api/chat/communities/${encodeURIComponent(community.id)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) return;

      await loadCommunities(false);
      if (action === 'join') {
        setSelectedCommunity({ ...community, isMember: true, memberCount: community.memberCount + 1 });
        setSelectedUser(null);
        setMobileShowThread(true);
      } else if (selectedCommunity?.id === community.id) {
        setSelectedCommunity(null);
        setMobileShowThread(false);
      }
    } catch {
      setError('Failed to update community membership.');
    }
  };

  const sendMessageText = async (text: string, retryId?: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const isCommunityMode = activeTab === 'communities' && selectedCommunity;
    const isPeerMode = activeTab === 'chats' && selectedUser;
    if (!isCommunityMode && !isPeerMode) return;

    const optimisticId =
      retryId ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0').slice(0, 12)}`);

    const optimisticMsg: PeerMessage = {
      id: optimisticId,
      senderId: currentUserId,
      senderName: session?.user?.name || 'You',
      content: trimmed,
      createdAt: new Date().toISOString(),
      status: 'sending',
    };

    setMessages((prev) =>
      retryId
        ? prev.map((m) => (m.id === retryId ? optimisticMsg : m))
        : [...prev, optimisticMsg]
    );
    setError(null);
    resetBackoffRef.current?.();

    try {
      const url = isCommunityMode
        ? `/api/chat/communities/${encodeURIComponent(selectedCommunity.id)}/messages`
        : '/api/chat/messages';

      const payload = isCommunityMode
        ? { id: optimisticId, content: trimmed }
        : { id: optimisticId, peerId: selectedUser!.id, content: trimmed };

      const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to send message');
      }

      const saved: PeerMessage = { ...json.data, status: 'sent' };
      if (typeof json.data?.version === 'number') {
        roomVersionRef.current = json.data.version;
      }
      if (saved.createdAt) {
        lastMessageAtRef.current = saved.createdAt;
      }

      setMessages((prev) => {
        const deduped = new Map<string, PeerMessage>();
        for (const m of prev) {
          deduped.set(m.id, m.id === optimisticId ? saved : m);
        }
        deduped.set(saved.id, saved);
        return Array.from(deduped.values()).sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
      });

      if (isPeerMode && selectedUser) {
        setHistoryUsers((prev) => {
          const exists = prev.some((u) => u.id === selectedUser.id);
          const updated = exists
            ? prev.map((u) =>
                u.id === selectedUser.id
                  ? { ...u, lastMessage: trimmed, lastMessageAt: saved.createdAt }
                  : u
              )
            : [{ ...selectedUser, lastMessage: trimmed, lastMessageAt: saved.createdAt }, ...prev];
          return updated;
        });
        void loadChatHistory(false);
      } else if (isCommunityMode && selectedCommunity) {
        setJoinedCommunities((prev) =>
          prev.map((c) =>
            c.id === selectedCommunity.id
              ? { ...c, lastMessage: trimmed, lastMessageAt: saved.createdAt }
              : c
          )
        );
        void loadCommunities(false);
      }
    } catch (err) {
      if (process.env.NODE_ENV === 'development') {
        console.error('sendMessageText error:', err);
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === optimisticId ? { ...m, status: 'failed' } : m))
      );
      setError('Message failed to send. Tap retry on the message.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const text = draft;
    setDraft('');
    await sendMessageText(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (draft.trim()) {
        const text = draft;
        setDraft('');
        void sendMessageText(text);
      }
    }
  };

  const isSearchingUsers = activeTab === 'chats' && searchQuery.trim().length > 0;
  const dmDisabled = isBlockedByMe || hasBlockedMe;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Chat & Communities</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Search athletes by username, check fitness profiles, or join fitness communities.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-medium">
          Messages auto-delete after 24h
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs min-h-[580px]">
        {/* Left Sidebar */}
        <div
          className={`md:col-span-4 min-w-0 border-b md:border-b-0 md:border-r border-slate-200 flex-col bg-slate-50/40 ${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Tabs: Chats | Communities */}
          <div className="grid grid-cols-2 p-2 gap-1.5 bg-white border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('chats')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'chats'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chats</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('communities')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'communities'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Communities</span>
            </button>
          </div>

          {activeTab === 'chats' ? (
            <>
              <div className="p-3 border-b border-slate-200 bg-white">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by @username..."
                    className="w-full pl-9 pr-8 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-slate-50"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div
                onScroll={handleChatsScroll}
                className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[500px]"
              >
                {isSearchingUsers ? (
                  searchLoading ? (
                    <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Searching users...</span>
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 space-y-1.5">
                      <Users className="w-6 h-6 mx-auto text-slate-300" />
                      <p>No users found matching &ldquo;{searchQuery}&rdquo;.</p>
                    </div>
                  ) : (
                  <>
                    {searchResults.map((u) => (
                      <div
                        key={u.id}
                        className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-white transition"
                      >
                        <button
                          type="button"
                          onClick={() => selectUserForChat(u)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left"
                        >
                          <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-semibold flex items-center justify-center text-xs shrink-0">
                            {u.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 truncate">{u.name}</p>
                            <p className="text-[11px] text-emerald-700 truncate">
                              {u.username ? `@${u.username}` : 'No username yet'}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void openUserProfile(u.id)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0"
                        >
                          Profile
                        </button>
                      </div>
                    ))}
                    {searchLoadingMore && (
                      <div className="p-3 text-center text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading more accounts...</span>
                      </div>
                    )}
                  </>
                  )
                ) : historyLoading ? (
                  <ChatListSkeleton />
                ) : historyError ? (
                  <div className="p-6 text-center text-xs text-slate-600 space-y-2.5">
                    <p className="font-medium text-slate-700">{historyError}</p>
                    <button
                      type="button"
                      onClick={() => void loadChatHistory(true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  </div>
                ) : historyUsers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                    <Search className="w-6 h-6 mx-auto text-slate-300" />
                    <p className="font-medium text-slate-500">No chat history yet</p>
                    <p>Search for someone by their @username above to start chatting.</p>
                  </div>
                ) : (
                  <>
                  {historyUsers.map((u) => {
                    const isSelected = selectedUser?.id === u.id && activeTab === 'chats';
                    const unread = u.unreadCount || 0;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => selectUserForChat(u)}
                        className={`w-full text-left px-4 py-3 flex items-center gap-3 transition ${
                          isSelected ? 'bg-emerald-50 border-r-2 border-emerald-600' : 'hover:bg-white'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-semibold flex items-center justify-center text-xs shrink-0">
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {u.name}
                              {u.username && (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                  @{u.username}
                                </span>
                              )}
                            </p>
                            {u.lastMessageAt && (
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {formatCompactTime(u.lastMessageAt)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-[11px] text-slate-500 truncate">
                              {u.isBlockedByMe ? 'Blocked user' : u.lastMessage || 'Start chatting'}
                            </p>
                            {unread > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                                {unread}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {historyLoadingMore && (
                    <div className="p-3 text-center text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading more chats...</span>
                    </div>
                  )}
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="p-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">Your Communities</span>
                <button
                  type="button"
                  onClick={() => setShowCreateCommunity(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              </div>

              <div
                onScroll={handleChatsScroll}
                className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[500px]"
              >
                {communitiesLoading ? (
                  <ChatListSkeleton />
                ) : communitiesError ? (
                  <div className="p-6 text-center text-xs text-slate-600 space-y-2.5">
                    <p className="font-medium text-slate-700">{communitiesError}</p>
                    <button
                      type="button"
                      onClick={() => void loadCommunities(true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  </div>
                ) : (
                  <>
                    {joinedCommunities.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-400 space-y-1.5">
                        <Hash className="w-6 h-6 mx-auto text-slate-300" />
                        <p>You haven&apos;t joined any communities yet.</p>
                      </div>
                    ) : (
                      joinedCommunities.map((c) => {
                        const isSelected = selectedCommunity?.id === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCommunity(c);
                              setSelectedUser(null);
                              setMobileShowThread(true);
                            }}
                            className={`w-full text-left px-4 py-3 flex items-center gap-3 transition ${
                              isSelected ? 'bg-emerald-50 border-r-2 border-emerald-600' : 'hover:bg-white'
                            }`}
                          >
                            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center text-xs shrink-0">
                              <Hash className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-slate-900 truncate">{c.name}</p>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {c.lastMessage || c.description || 'No messages yet'}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}

                    {discoverCommunities.length > 0 && (
                      <div className="bg-slate-50/70">
                        <div className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">
                          Discover Communities
                        </div>
                        {discoverCommunities.map((c) => (
                          <div
                            key={c.id}
                            className="px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-100 last:border-b-0"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-slate-900 truncate">{c.name}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {c.description || `${c.memberCount} members`}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleJoinOrLeaveCommunity(c, 'join')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                            >
                              Join
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right Thread Area */}
        <div
          className={`md:col-span-8 min-w-0 flex-col h-[580px] ${
            mobileShowThread ? 'flex' : 'hidden md:flex'
          }`}
        >
          {activeTab === 'chats' && selectedUser ? (
            <>
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void openUserProfile(selectedUser.id)}
                    className="flex items-center gap-2.5 text-left min-w-0 hover:opacity-80 transition"
                  >
                    <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center text-xs shrink-0">
                      {selectedUser.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{selectedUser.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {selectedUser.username ? `@${selectedUser.username}` : 'Tap to view fitness profile'}
                      </p>
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void openUserProfile(selectedUser.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    <UserIcon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Profile</span>
                  </button>
                  <button
                    type="button"
                    disabled={blockBusy}
                    onClick={() => void handleToggleBlock(selectedUser.id, isBlockedByMe)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                      isBlockedByMe
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    {isBlockedByMe ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Unblock</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#fafafa]">
                {messagesLoading && messages.length === 0 ? (
                  <MessagesSkeleton />
                ) : threadError && messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-600 space-y-2.5">
                    <p className="text-xs font-medium">{threadError}</p>
                    <button
                      type="button"
                      onClick={() => void fetchPeerMessages(selectedUser.id, true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
                    <MessageSquare className="w-8 h-8 text-slate-300" />
                    <p className="text-xs">No messages yet. Say hi!</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === currentUserId;
                    return (
                      <div
                        key={msg.id}
                        className={`flex animate-chat-message ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs ${
                            isMine
                              ? msg.status === 'failed'
                                ? 'bg-rose-600 text-white rounded-br-sm'
                                : 'bg-emerald-600 text-white rounded-br-sm'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          <div
                            className={`flex items-center justify-end gap-2 text-[10px] mt-1 ${
                              isMine ? 'text-emerald-100' : 'text-slate-400'
                            }`}
                          >
                            <span>{formatCompactTime(msg.createdAt)}</span>
                            {isMine && msg.status === 'sending' && <span>Sending...</span>}
                            {isMine && msg.status === 'failed' && (
                              <button
                                type="button"
                                onClick={() => void sendMessageText(msg.content, msg.id)}
                                className="inline-flex items-center gap-1 underline font-semibold text-white"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Failed - tap to retry
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {error && (
                <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-rose-700 text-xs">
                  {error}
                </div>
              )}

              {dmDisabled ? (
                <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs text-slate-600">
                  <span>
                    {isBlockedByMe
                      ? `You blocked ${selectedUser.name}. Unblock to send messages.`
                      : 'You cannot send messages to this user.'}
                  </span>
                  {isBlockedByMe && (
                    <button
                      type="button"
                      disabled={blockBusy}
                      onClick={() => void handleToggleBlock(selectedUser.id, true)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shrink-0"
                    >
                      Unblock
                    </button>
                  )}
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  className="p-3 border-t border-slate-200 bg-white flex items-end gap-2"
                >
                  <textarea
                    rows={1}
                    maxLength={2000}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={`Message ${selectedUser.name}... (Enter to send)`}
                    className="flex-1 px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none max-h-28"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
              )}
            </>
          ) : activeTab === 'communities' && selectedCommunity ? (
            <>
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                    aria-label="Back to communities"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center text-xs shrink-0">
                    <Hash className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{selectedCommunity.name}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {selectedCommunity.memberCount}{' '}
                      {selectedCommunity.memberCount === 1 ? 'member' : 'members'}
                      {selectedCommunity.description ? ` • ${selectedCommunity.description}` : ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleJoinOrLeaveCommunity(selectedCommunity, 'leave')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-semibold text-slate-600 shrink-0 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Leave</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#fafafa]">
                {messagesLoading && messages.length === 0 ? (
                  <MessagesSkeleton />
                ) : threadError && messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-600 space-y-2.5">
                    <p className="text-xs font-medium">{threadError}</p>
                    <button
                      type="button"
                      onClick={() => void fetchCommunityMessages(selectedCommunity.id, true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
                    <Hash className="w-8 h-8 text-slate-300" />
                    <p className="text-xs">No messages yet. Say hi!</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === currentUserId;
                    return (
                      <div
                        key={msg.id}
                        className={`flex animate-chat-message ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs ${
                            isMine
                              ? msg.status === 'failed'
                                ? 'bg-rose-600 text-white rounded-br-sm'
                                : 'bg-emerald-600 text-white rounded-br-sm'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                          }`}
                        >
                          {!isMine && (
                            <button
                              type="button"
                              onClick={() => void openUserProfile(msg.senderId)}
                              className="text-[11px] font-bold text-emerald-700 hover:underline mb-0.5 block"
                            >
                              {msg.senderName}
                              {msg.senderUsername ? ` (@${msg.senderUsername})` : ''}
                            </button>
                          )}
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          <div
                            className={`flex items-center justify-end gap-2 text-[10px] mt-1 ${
                              isMine ? 'text-emerald-100' : 'text-slate-400'
                            }`}
                          >
                            <span>{formatCompactTime(msg.createdAt)}</span>
                            {isMine && msg.status === 'sending' && <span>Sending...</span>}
                            {isMine && msg.status === 'failed' && (
                              <button
                                type="button"
                                onClick={() => void sendMessageText(msg.content, msg.id)}
                                className="inline-flex items-center gap-1 underline font-semibold text-white"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Failed - tap to retry
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {error && (
                <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-rose-700 text-xs">
                  {error}
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="p-3 border-t border-slate-200 bg-white flex items-end gap-2"
              >
                <textarea
                  rows={1}
                  maxLength={2000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={`Message #${selectedCommunity.name}... (Enter to send)`}
                  className="flex-1 px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none max-h-28"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-2 p-6 text-center">
              {activeTab === 'chats' ? (
                <>
                  <MessageSquare className="w-8 h-8 text-slate-300" />
                  <p>Select a conversation or search by @username on the left to start chatting.</p>
                </>
              ) : (
                <>
                  <Users className="w-8 h-8 text-slate-300" />
                  <p>Select or create a community on the left to chat with members.</p>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Create Community Modal */}
      {showCreateCommunity && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Create Community</h3>
              <button
                type="button"
                onClick={() => setShowCreateCommunity(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCommunity} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Community Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={newCommName}
                  onChange={(e) => setNewCommName(e.target.value)}
                  placeholder="Morning Runners"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  maxLength={240}
                  value={newCommDesc}
                  onChange={(e) => setNewCommDesc(e.target.value)}
                  placeholder="Share daily runs, nutrition tips, and PRs..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateCommunity(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingComm || newCommName.trim().length < 2}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {creatingComm ? 'Creating...' : 'Create Community'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Public Fitness Profile Modal */}
      {profileModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Fitness Profile</h3>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {profileLoading ? (
              <div className="py-8 flex items-center justify-center text-xs text-slate-400 gap-2">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Loading profile...</span>
              </div>
            ) : !viewedProfile ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Could not load user profile.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-base shrink-0">
                    {viewedProfile.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-base font-bold text-slate-900">{viewedProfile.name}</p>
                      {viewedProfile.role === 'admin' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          <Shield className="w-3 h-3" />
                          Admin
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-emerald-700 font-medium">
                      {viewedProfile.username ? `@${viewedProfile.username}` : 'No username'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <UserIcon className="w-3.5 h-3.5" />
                      <span>Age & Gender</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {viewedProfile.age ? `${viewedProfile.age} yrs` : '—'}
                      {viewedProfile.gender ? ` • ${formatEnumLabel(viewedProfile.gender)}` : ''}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Ruler className="w-3.5 h-3.5" />
                      <span>Height</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {viewedProfile.height ? `${viewedProfile.height} cm` : 'Not set'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Scale className="w-3.5 h-3.5" />
                      <span>Weight</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {viewedProfile.weight ? `${viewedProfile.weight} kg` : 'Not set'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Target className="w-3.5 h-3.5" />
                      <span>Fitness Goal</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {formatEnumLabel(viewedProfile.fitnessGoal)}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Activity className="w-3.5 h-3.5" />
                      <span>Activity Level</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {formatEnumLabel(viewedProfile.activityLevel)}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Flame className="w-3.5 h-3.5" />
                      <span>Daily Target</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {viewedProfile.dailyCalorieTarget
                        ? `${viewedProfile.dailyCalorieTarget} kcal`
                        : 'Not set'}
                    </p>
                  </div>
                </div>

                {(viewedProfile.proteinTarget ||
                  viewedProfile.carbsTarget ||
                  viewedProfile.fatsTarget) && (
                  <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-100 flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-900">Macro Targets</span>
                    <span className="text-emerald-800">
                      P: {viewedProfile.proteinTarget ?? 0}g • C: {viewedProfile.carbsTarget ?? 0}g • F:{' '}
                      {viewedProfile.fatsTarget ?? 0}g
                    </span>
                  </div>
                )}

                {viewedProfile.id !== currentUserId && (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    {viewedProfile.viewerIsAdmin && (
                      <>
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() =>
                            void handleToggleAdmin(
                              viewedProfile.id,
                              viewedProfile.role === 'admin'
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold mr-auto ${
                            viewedProfile.role === 'admin'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                              : 'bg-slate-900 text-white hover:bg-slate-800'
                          }`}
                        >
                          <Shield className="w-3.5 h-3.5" />
                          <span>
                            {adminBusy
                              ? 'Updating...'
                              : viewedProfile.role === 'admin'
                                ? 'Remove Admin'
                                : 'Make Admin'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() =>
                            void handleAdminDeleteUser(viewedProfile.id, viewedProfile.name)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete User</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={blockBusy}
                      onClick={() =>
                        void handleToggleBlock(viewedProfile.id, viewedProfile.isBlockedByMe)
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold ${
                        viewedProfile.isBlockedByMe
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {viewedProfile.isBlockedByMe ? (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Unblock</span>
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5" />
                          <span>Block</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectUserForChat({
                          id: viewedProfile.id,
                          name: viewedProfile.name,
                          username: viewedProfile.username,
                          image: viewedProfile.image,
                          isBlockedByMe: viewedProfile.isBlockedByMe,
                        });
                        setProfileModalOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Message</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
