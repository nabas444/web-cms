import { apiRequest } from '../client.js';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export function getUnreadNotificationCount({ signal } = {}) {
  return apiRequest('/notifications/unread-count', { signal });
}

export function listNotifications(params = {}, { signal } = {}) {
  return apiRequest(`/notifications${toQuery(params)}`, { signal });
}

export function markNotificationsBatchRead(notificationIds) {
  return apiRequest('/notifications/read-batch', {
    method: 'POST',
    body: { notificationIds },
  });
}

export function markAllNotificationsRead() {
  return apiRequest('/notifications/read-all', { method: 'POST' });
}

export function markNotificationRead(notificationId) {
  return apiRequest(`/notifications/${notificationId}/read`, { method: 'POST' });
}

export function listAnnouncements(params = {}) {
  return apiRequest(`/announcements${toQuery(params)}`);
}

export function markAnnouncementRead(announcementId) {
  return apiRequest(`/announcements/${announcementId}/read`, { method: 'POST' });
}
