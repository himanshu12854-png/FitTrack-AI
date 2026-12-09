'use client';

import { signOut } from 'next-auth/react';
import { signOutFirebase } from '@/lib/firebase-client';
import { invalidateCachePrefix } from '@/lib/client-cache';

let pendingLogoutPromise: Promise<unknown> | null = null;

interface MinimalRouter {
  replace: (href: string) => void;
}

/**
 * Immediately clears client caches and navigates to `/login?logout=1`,
 * while running Firebase + Auth.js sign-out in the background.
 */
export function performInstantLogout(router: MinimalRouter): void {
  invalidateCachePrefix('');

  const job = Promise.allSettled([
    signOutFirebase(),
    signOut({ redirect: false }),
  ]).finally(() => {
    if (pendingLogoutPromise === job) {
      pendingLogoutPromise = null;
    }
  });

  pendingLogoutPromise = job;
  router.replace('/login?logout=1');
}

/**
 * Resolves immediately unless a background logout is still in flight,
 * preventing a late sign-out response from clearing a newly created session.
 */
export async function waitForPendingLogout(): Promise<void> {
  if (pendingLogoutPromise) {
    await pendingLogoutPromise;
  }
}
