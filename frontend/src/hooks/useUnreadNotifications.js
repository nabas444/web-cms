import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationsBatchRead,
} from '../api/endpoints/notifications.js';
import { useAuth } from '../auth/AuthContext.jsx';

const SYNC_CHANNEL = 'aau-cms-notifications-sync';
const SYNC_STORAGE_KEY = 'aau_cms_notif_sync_v1';
const POLL_INTERVAL_MS = 60_000;
const TAB_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Monotonic generation counter preventing in-flight poll responses that started
 * before a local mark-read mutation from overwriting the optimistic unread count.
 */
let mutationEpoch = 0;

export function getNotificationMutationEpoch() {
  return mutationEpoch;
}

export function bumpNotificationMutationEpoch() {
  mutationEpoch += 1;
  return mutationEpoch;
}

export function unreadCountQueryKey(userId) {
  return ['notifications', 'unread-count', userId ?? 'anon'];
}

function broadcastUnreadSync(userId, unreadCount) {
  if (!userId || typeof window === 'undefined') return;
  const payload = {
    senderTabId: TAB_ID,
    userId: Number(userId),
    unreadCount: Number(unreadCount),
    ts: Date.now(),
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability
  }
  try {
    window.localStorage?.setItem(SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function patchNotificationListCaches(qc, updater) {
  const previous = qc.getQueriesData({ queryKey: ['notifications', 'list'] });
  for (const [key, value] of previous) {
    if (!value || !Array.isArray(value.items)) continue;
    qc.setQueryData(key, updater(value));
  }
  const previousPopover = qc.getQueriesData({ queryKey: ['notifications', 'popover'] });
  for (const [key, value] of previousPopover) {
    if (!value || !Array.isArray(value.items)) continue;
    qc.setQueryData(key, updater(value));
  }
  return [...previous, ...previousPopover];
}

function restoreSnapshots(qc, snapshots) {
  for (const [key, value] of snapshots) {
    qc.setQueryData(key, value);
  }
}

/**
 * Single source of truth for the authenticated user's unread notification count.
 * Consumed by the top-bar NotificationPanel bell badge, NotificationsPage, and any other counter.
 * - Polls every 60s when the tab is visible (pauses when hidden) and refetches on focus.
 * - Keeps multiple open tabs in sync via BroadcastChannel + storage fallback.
 * - Discards stale in-flight poll responses when a mark-read mutation occurred mid-flight.
 */
export function useUnreadNotificationCount() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const userId = user?.userId ?? null;
  const key = useMemo(() => unreadCountQueryKey(userId), [userId]);
  const fallbackCount = Number(user?.unreadNotifications ?? 0);

  const query = useQuery({
    queryKey: key,
    enabled: Boolean(userId),
    placeholderData: (prev) => (prev !== undefined ? prev : { unreadCount: fallbackCount }),
    refetchInterval: POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      const startEpoch = mutationEpoch;
      const res = await getUnreadNotificationCount({ signal });
      // Discard stale poll response if a mark-read mutation began while this poll was in flight
      if (startEpoch !== mutationEpoch) {
        const current = qc.getQueryData(key);
        if (current && typeof current.unreadCount === 'number') {
          return current;
        }
      }
      return { unreadCount: Number(res?.unreadCount ?? 0) };
    },
  });

  // Refresh when tab returns to visible + sync across open tabs of the same user
  useEffect(() => {
    if (!userId || typeof window === 'undefined') return undefined;

    function handleIncomingSync(payload) {
      if (!payload || payload.senderTabId === TAB_ID) return;
      if (Number(payload.userId) !== Number(userId)) return;
      if (typeof payload.unreadCount === 'number') {
        qc.setQueryData(key, { unreadCount: Math.max(0, payload.unreadCount) });
        qc.invalidateQueries({ queryKey: ['notifications', 'list'] });
        qc.invalidateQueries({ queryKey: ['notifications', 'popover'] });
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        qc.invalidateQueries({ queryKey: key });
      }
    }

    function handleStorage(ev) {
      if (ev.key !== SYNC_STORAGE_KEY || !ev.newValue) return;
      try {
        handleIncomingSync(JSON.parse(ev.newValue));
      } catch {
        // Ignore malformed storage payload
      }
    }

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(SYNC_CHANNEL);
        channel.onmessage = (ev) => handleIncomingSync(ev.data);
      }
    } catch {
      channel = null;
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorage);
      try {
        channel?.close();
      } catch {
        // Ignore close error
      }
    };
  }, [userId, qc, key]);

  const unreadCount = Math.max(
    0,
    Number(query.data?.unreadCount ?? fallbackCount)
  );

  return {
    unreadCount,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

/**
 * Optimistically marks a specific list of displayed notifications as read.
 * Rolls back unread count and list caches cleanly if the network request fails.
 */
export function useMarkBatchNotificationsRead() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const userId = user?.userId ?? null;
  const countKey = unreadCountQueryKey(userId);

  return useMutation({
    mutationFn: ({ notificationIds }) => markNotificationsBatchRead(notificationIds),
    onMutate: async ({ notificationIds }) => {
      bumpNotificationMutationEpoch();
      await qc.cancelQueries({ queryKey: countKey });

      const uniqueIds = [...new Set(notificationIds.map((id) => Number(id)))];
      const idSet = new Set(uniqueIds);
      const prevCountData = qc.getQueryData(countKey);
      const baseCount = Number(prevCountData?.unreadCount ?? user?.unreadNotifications ?? 0);
      const optimisticCount = Math.max(0, baseCount - uniqueIds.length);
      const nowIso = new Date().toISOString();

      qc.setQueryData(countKey, { unreadCount: optimisticCount });

      const listSnapshots = patchNotificationListCaches(qc, (data) => ({
        ...data,
        unreadCount: optimisticCount,
        items: data.items.map((item) =>
          idSet.has(Number(item.notificationId)) && !item.readAt
            ? { ...item, readAt: nowIso }
            : item
        ),
      }));

      broadcastUnreadSync(userId, optimisticCount);
      return { prevCountData, listSnapshots, baseCount };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      if (ctx.prevCountData !== undefined) {
        qc.setQueryData(countKey, ctx.prevCountData);
      } else {
        qc.setQueryData(countKey, { unreadCount: ctx.baseCount });
      }
      restoreSnapshots(qc, ctx.listSnapshots || []);
      broadcastUnreadSync(userId, ctx.baseCount);
    },
    onSuccess: (res) => {
      if (typeof res?.unreadCount === 'number') {
        const exact = Math.max(0, Number(res.unreadCount));
        qc.setQueryData(countKey, { unreadCount: exact });
        broadcastUnreadSync(userId, exact);
      }
      qc.invalidateQueries({ queryKey: ['notifications', 'list'] });
    },
  });
}

/**
 * Optimistically marks ALL unread notifications of the signed-in user as read.
 */
export function useMarkAllNotificationsRead() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const userId = user?.userId ?? null;
  const countKey = unreadCountQueryKey(userId);

  return useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onMutate: async () => {
      bumpNotificationMutationEpoch();
      await qc.cancelQueries({ queryKey: countKey });

      const prevCountData = qc.getQueryData(countKey);
      const baseCount = Number(prevCountData?.unreadCount ?? user?.unreadNotifications ?? 0);
      const nowIso = new Date().toISOString();

      qc.setQueryData(countKey, { unreadCount: 0 });
      const listSnapshots = patchNotificationListCaches(qc, (data) => ({
        ...data,
        unreadCount: 0,
        items: data.items.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })),
      }));

      broadcastUnreadSync(userId, 0);
      return { prevCountData, listSnapshots, baseCount };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      if (ctx.prevCountData !== undefined) {
        qc.setQueryData(countKey, ctx.prevCountData);
      } else {
        qc.setQueryData(countKey, { unreadCount: ctx.baseCount });
      }
      restoreSnapshots(qc, ctx.listSnapshots || []);
      broadcastUnreadSync(userId, ctx.baseCount);
    },
    onSuccess: () => {
      qc.setQueryData(countKey, { unreadCount: 0 });
      broadcastUnreadSync(userId, 0);
      qc.invalidateQueries({ queryKey: ['notifications', 'list'] });
      qc.invalidateQueries({ queryKey: ['notifications', 'popover'] });
    },
  });
}

/**
 * Optimistically marks a single notification as read (e.g. clicking an item).
 */
export function useMarkSingleNotificationRead() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const userId = user?.userId ?? null;
  const countKey = unreadCountQueryKey(userId);

  return useMutation({
    mutationFn: ({ notificationId }) => markNotificationRead(notificationId),
    onMutate: async ({ notificationId, wasUnread = true }) => {
      bumpNotificationMutationEpoch();
      await qc.cancelQueries({ queryKey: countKey });

      const prevCountData = qc.getQueryData(countKey);
      const baseCount = Number(prevCountData?.unreadCount ?? user?.unreadNotifications ?? 0);
      const optimisticCount = wasUnread ? Math.max(0, baseCount - 1) : baseCount;
      const nowIso = new Date().toISOString();

      qc.setQueryData(countKey, { unreadCount: optimisticCount });
      const listSnapshots = patchNotificationListCaches(qc, (data) => ({
        ...data,
        unreadCount: optimisticCount,
        items: data.items.map((item) =>
          Number(item.notificationId) === Number(notificationId) && !item.readAt
            ? { ...item, readAt: nowIso }
            : item
        ),
      }));

      broadcastUnreadSync(userId, optimisticCount);
      return { prevCountData, listSnapshots, baseCount };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      if (ctx.prevCountData !== undefined) {
        qc.setQueryData(countKey, ctx.prevCountData);
      } else {
        qc.setQueryData(countKey, { unreadCount: ctx.baseCount });
      }
      restoreSnapshots(qc, ctx.listSnapshots || []);
      broadcastUnreadSync(userId, ctx.baseCount);
    },
    onSuccess: (res) => {
      if (typeof res?.unreadCount === 'number') {
        const exact = Math.max(0, Number(res.unreadCount));
        qc.setQueryData(countKey, { unreadCount: exact });
        broadcastUnreadSync(userId, exact);
      }
      qc.invalidateQueries({ queryKey: ['notifications', 'list'] });
    },
  });
}
