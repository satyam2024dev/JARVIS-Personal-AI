import apiClient, { API_BASE_URL } from './apiClient';

export async function fetchAgentCapabilities() {
  const { data } = await apiClient.get('/agent/capabilities');
  return data;
}

export async function fetchAgentTasks(status = 'ALL') {
  const params = {};
  if (status && status !== 'ALL') {
    params.status = status;
  }
  const { data } = await apiClient.get('/agent/tasks', { params });
  return data?.tasks || [];
}

export async function fetchAgentTaskById(taskId) {
  const { data } = await apiClient.get(`/agent/tasks/${taskId}`);
  return data?.task;
}

export async function createAgentTaskApi({ description, source = 'TEXT' }) {
  const { data } = await apiClient.post('/agent/tasks', {
    description,
    source,
    waitForRun: false,
  });
  return data?.task;
}

export async function approveAgentTaskStepApi(taskId, stepIndex = null) {
  const { data } = await apiClient.post(`/agent/tasks/${taskId}/approve`, {
    stepIndex,
    waitForRun: false,
  });
  return data?.task;
}

export async function rejectAgentTaskStepApi(taskId, stepIndex = null, reason = '') {
  const { data } = await apiClient.post(`/agent/tasks/${taskId}/reject`, {
    stepIndex,
    reason,
  });
  return data?.task;
}

export async function cancelAgentTaskApi(taskId) {
  const { data } = await apiClient.post(`/agent/tasks/${taskId}/cancel`);
  return data?.task;
}

/**
 * Subscribes to live AgentTask SSE progress events with cookie credentials.
 */
export function subscribeToAgentTaskStream(taskId, { onUpdate, onError } = {}) {
  const url = `${API_BASE_URL}/agent/tasks/${taskId}/stream`;
  const source = new EventSource(url, { withCredentials: true });

  const handleTaskPayload = (event) => {
    try {
      const parsed = JSON.parse(event.data);
      const taskObj = parsed?.task || parsed;
      if (taskObj?.id) {
        onUpdate?.(taskObj);
      }
    } catch {
      // Ignore malformed SSE payload
    }
  };

  const events = [
    'task_update',
    'step_started',
    'step_completed',
    'waiting_approval',
    'task_completed',
    'task_failed',
    'task_cancelled',
  ];

  for (const evtName of events) {
    source.addEventListener(evtName, handleTaskPayload);
  }

  source.onerror = (err) => {
    onError?.(err);
    source.close();
  };

  return () => {
    source.close();
  };
}
