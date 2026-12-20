import { apiRequest } from '../client.js';

export function getMyProfile() {
  return apiRequest('/me/profile');
}

export function updateMyProfile(payload) {
  return apiRequest('/me/profile', { method: 'PATCH', body: payload });
}

export function uploadMyPhoto(file) {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/me/photo', { method: 'POST', body: form });
}

export function deleteMyPhoto() {
  return apiRequest('/me/photo', { method: 'DELETE' });
}
