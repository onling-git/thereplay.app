import { API_BASE } from './base';

async function request(path, options = {}) {
  const token = localStorage.getItem('authToken');
  const response = await fetch(`${API_BASE}/api/creator${path}`, {
    cache: 'no-store',
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json();
  if (!response.ok) {
    const error = new Error(body.error || 'Creator commentary is unavailable');
    error.status = response.status;
    throw error;
  }
  return body;
}

export const getCreatorComments = (matchId) => request(`/matches/${encodeURIComponent(matchId)}/comments`);
export const publishCreatorComment = (matchId, teamSlug, text) => request(`/matches/${encodeURIComponent(matchId)}/comments`, {
  method: 'POST', body: JSON.stringify({ team_slug: teamSlug, text }),
});
export const hideCreatorComment = (id) => request(`/comments/${encodeURIComponent(id)}/hide`, { method: 'PATCH' });
export const getCreatorReview = (matchId) => request(`/matches/${encodeURIComponent(matchId)}/review`);
export const getEditableCreatorComments = (matchId) => request(`/matches/${encodeURIComponent(matchId)}/editable-comments`);
export const editCreatorComment = (id, text, originalText) => request(`/comments/${encodeURIComponent(id)}`, {
  method: 'PATCH', body: JSON.stringify({ text, original_text: originalText }),
});
