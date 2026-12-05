import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageMembers,
  canModerate,
  canSendCommunityMessage,
  canViewCommunity,
  canViewMembers,
  filterVisibleMembers,
  sanitizeCommunityForViewer,
  type Community,
  type CommunityMember,
} from '../community-auth.ts';

describe('private community authorization & hidden superadmin', () => {
  it('blocks non-members from viewing community details, chat, or members', () => {
    const nonMember = { isMember: false, memberRole: null, isSuperadmin: false };
    assert.equal(canViewCommunity(nonMember), false);
    assert.equal(canViewMembers(nonMember), false);
    assert.equal(canManageMembers(nonMember), false);
    assert.equal(canModerate(nonMember), false);
    assert.equal(canSendCommunityMessage(nonMember), false);
  });

  it('allows regular members to view community & chat, but NOT manage members', () => {
    const member = { isMember: true, memberRole: 'member' as const, isSuperadmin: false };
    assert.equal(canViewCommunity(member), true);
    assert.equal(canViewMembers(member), true);
    assert.equal(canSendCommunityMessage(member), true);
    assert.equal(canManageMembers(member), false);
    assert.equal(canModerate(member), false);
  });

  it('allows community admin to approve/reject requests and moderate', () => {
    const admin = { isMember: true, memberRole: 'admin' as const, isSuperadmin: false };
    assert.equal(canViewCommunity(admin), true);
    assert.equal(canViewMembers(admin), true);
    assert.equal(canManageMembers(admin), true);
    assert.equal(canModerate(admin), true);
  });

  it('grants superadmin view, chat (via generic label), & moderation access in every community', () => {
    const superadmin = { isMember: false, memberRole: null, isSuperadmin: true };
    assert.equal(canViewCommunity(superadmin), true);
    assert.equal(canViewMembers(superadmin), true);
    assert.equal(canManageMembers(superadmin), true);
    assert.equal(canModerate(superadmin), true);
    assert.equal(canSendCommunityMessage(superadmin), true);
  });

  it('never exposes hidden superadmin in member lists or counts sent to non-superadmins', () => {
    const superadminIds = new Set(['super-1']);
    const rawMembers: CommunityMember[] = [
      {
        communityId: 'c1',
        userId: 'user-1',
        name: 'Alice',
        username: 'alice',
        role: 'admin',
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        communityId: 'c1',
        userId: 'user-2',
        name: 'Bob',
        username: 'bob',
        role: 'member',
        joinedAt: '2026-01-02T00:00:00.000Z',
      },
      {
        communityId: 'c1',
        userId: 'super-1',
        name: 'Platform Owner',
        username: 'owner',
        role: 'admin',
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const forRegular = filterVisibleMembers(rawMembers, false, superadminIds, 'user-1');
    assert.equal(forRegular.visibleCount, 2);
    assert.equal(forRegular.members.length, 2);
    assert.deepEqual(
      forRegular.members.map((m) => m.userId),
      ['user-1', 'user-2']
    );
    assert.equal(forRegular.members.some((m) => m.userId === 'super-1'), false);

    // Only the real community admin gets the 'admin' role/badge; regular member stays 'member'
    assert.equal(forRegular.members.find((m) => m.userId === 'user-1')?.role, 'admin');
    assert.equal(forRegular.members.find((m) => m.userId === 'user-2')?.role, 'member');

    // Community admin's members-list response also never contains the superadmin
    const forCommunityAdmin = filterVisibleMembers(rawMembers, false, superadminIds, 'user-1');
    assert.equal(forCommunityAdmin.members.some((m) => m.userId === 'super-1'), false);
    assert.equal(forCommunityAdmin.visibleCount, 2);

    // Superadmin can still see the real data while visibleCount excludes superadmin
    const forSuperadmin = filterVisibleMembers(rawMembers, true, superadminIds, 'user-1');
    assert.equal(forSuperadmin.members.length, 3);
    assert.equal(forSuperadmin.visibleCount, 2);
  });

  it('never leaks inviteCode or lastMessage to non-members or regular members', () => {
    const community: Community = {
      id: 'c1',
      name: 'Morning Runners',
      description: '5am run club',
      createdBy: 'user-1',
      isPrivate: true,
      tags: ['improve_endurance'],
      memberCount: 12,
      isMember: false,
      lastMessage: 'Secret chat message',
      lastMessageAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      inviteCode: 'secret-invite-123',
      inviteEnabled: true,
    };

    const forNonMember = sanitizeCommunityForViewer(community, {
      isMember: false,
      memberRole: null,
      isSuperadmin: false,
    });
    assert.equal('inviteCode' in forNonMember, false);
    assert.equal('lastMessage' in forNonMember, false);

    const forMember = sanitizeCommunityForViewer(
      { ...community, isMember: true, memberRole: 'member' },
      { isMember: true, memberRole: 'member', isSuperadmin: false }
    ) as Community;
    assert.equal(forMember.inviteCode, undefined);

    const forAdmin = sanitizeCommunityForViewer(
      { ...community, isMember: true, memberRole: 'admin' },
      { isMember: true, memberRole: 'admin', isSuperadmin: false }
    ) as Community;
    assert.equal(forAdmin.inviteCode, 'secret-invite-123');
  });
});
