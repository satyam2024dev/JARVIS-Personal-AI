import apiClient, { API_BASE_URL } from './apiClient';

// Reminders
export async function fetchReminders({ filter = 'all', category = 'ALL', priority = 'ALL' } = {}) {
  const params = { filter };
  if (category && category !== 'ALL') params.category = category;
  if (priority && priority !== 'ALL') params.priority = priority;
  const { data } = await apiClient.get('/reminders', { params });
  return {
    reminders: data?.reminders || [],
    counts: data?.counts || { total: 0, upcoming: 0, overdue: 0, completed: 0, paused: 0 },
  };
}

export async function createReminderApi(payload) {
  const { data } = await apiClient.post('/reminders', payload);
  return data?.reminder;
}

export async function updateReminderApi(id, payload) {
  const { data } = await apiClient.patch(`/reminders/${id}`, payload);
  return data?.reminder;
}

export async function completeReminderApi(id) {
  const { data } = await apiClient.patch(`/reminders/${id}/complete`);
  return data?.reminder;
}

export async function deleteReminderApi(id) {
  const { data } = await apiClient.delete(`/reminders/${id}`);
  return data;
}

export async function fetchSchedulerStatusApi() {
  const { data } = await apiClient.get('/reminders/scheduler/status');
  return data?.scheduler;
}

export async function pauseSchedulerApi() {
  const { data } = await apiClient.post('/reminders/scheduler/pause');
  return data?.scheduler;
}

export async function resumeSchedulerApi() {
  const { data } = await apiClient.post('/reminders/scheduler/resume');
  return data?.scheduler;
}

// Notifications
export async function fetchNotificationsApi({ unreadOnly = false, limit = 50 } = {}) {
  const { data } = await apiClient.get('/notifications', {
    params: { unreadOnly: unreadOnly ? 'true' : undefined, limit },
  });
  return {
    notifications: data?.notifications || [],
    unreadCount: data?.unreadCount ?? 0,
  };
}

export async function markNotificationReadApi(id) {
  const { data } = await apiClient.patch(`/notifications/${id}/read`);
  return data;
}

export async function markAllNotificationsReadApi() {
  const { data } = await apiClient.patch('/notifications/read-all');
  return data;
}

export async function deleteNotificationApi(id) {
  const { data } = await apiClient.delete(`/notifications/${id}`);
  return data;
}

export function subscribeToNotificationStream({ onConnected, onNotification, onError } = {}) {
  const source = new EventSource(`${API_BASE_URL}/notifications/stream`, {
    withCredentials: true,
  });

  source.addEventListener('connected', (event) => {
    try {
      const parsed = JSON.parse(event.data);
      onConnected?.(parsed);
    } catch {
      // Ignore
    }
  });

  source.addEventListener('notification', (event) => {
    try {
      const parsed = JSON.parse(event.data);
      onNotification?.(parsed);
    } catch {
      // Ignore
    }
  });

  source.onerror = (err) => {
    onError?.(err);
  };

  return () => {
    source.close();
  };
}

// Daily Planner
export async function fetchTodayPlanApi({ dateKey, timezone } = {}) {
  const { data } = await apiClient.get('/planner/today', {
    params: { dateKey, timezone },
  });
  return data;
}

export async function addPlannerTaskApi(payload) {
  const { data } = await apiClient.post('/planner/tasks', payload);
  return data;
}

export async function updatePlannerTaskApi(itemId, payload) {
  const { data } = await apiClient.patch(`/planner/tasks/${itemId}`, payload);
  return data;
}

export async function deletePlannerTaskApi(itemId) {
  const { data } = await apiClient.delete(`/planner/tasks/${itemId}`);
  return data;
}

export async function generateDailyPlanApi(payload) {
  const { data } = await apiClient.post('/planner/generate', payload);
  return data;
}

export async function rescheduleUnfinishedApi(payload) {
  const { data } = await apiClient.post('/planner/reschedule', payload);
  return data;
}

// Analytics
export async function fetchAnalyticsOverviewApi(timezone) {
  const { data } = await apiClient.get('/analytics/overview', { params: { timezone } });
  return data?.overview;
}

export async function fetchAnalyticsDailyApi(days = 14, timezone) {
  const { data } = await apiClient.get('/analytics/daily', { params: { days, timezone } });
  return data;
}

export async function fetchAnalyticsWeeklyApi(weeks = 8, timezone) {
  const { data } = await apiClient.get('/analytics/weekly', { params: { weeks, timezone } });
  return data;
}

export async function fetchAnalyticsMonthlyApi(months = 6, timezone) {
  const { data } = await apiClient.get('/analytics/monthly', { params: { months, timezone } });
  return data;
}
