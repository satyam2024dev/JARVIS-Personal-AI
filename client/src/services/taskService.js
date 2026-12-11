import apiClient from './apiClient';

export async function fetchTasks({ status, priority, sortBy = 'dueDate', sortOrder = 'asc' } = {}) {
  const params = { sortBy, sortOrder };
  if (status && status !== 'ALL') params.status = status;
  if (priority && priority !== 'ALL') params.priority = priority;
  const { data } = await apiClient.get('/tasks', { params });
  return data;
}

export async function createTask(payload) {
  const { data } = await apiClient.post('/tasks', payload);
  return data?.task;
}

export async function updateTask(taskId, patch) {
  const { data } = await apiClient.patch(`/tasks/${taskId}`, patch);
  return data?.task;
}

export async function deleteTask(taskId) {
  const { data } = await apiClient.delete(`/tasks/${taskId}`);
  return data;
}
