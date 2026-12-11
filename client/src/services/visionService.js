import apiClient from './apiClient';

async function uploadVisualFile({ endpoint, file, prompt, onUploadProgress, signal }) {
  const formData = new FormData();
  formData.append('image', file);
  if (prompt && prompt.trim()) {
    formData.append('prompt', prompt.trim());
  }

  const { data } = await apiClient.post(endpoint, formData, {
    headers: {
      'Content-Type': undefined,
    },
    timeout: 45000,
    signal,
    onUploadProgress: (progressEvent) => {
      if (!onUploadProgress || !progressEvent.total) return;
      const pct = Math.min(100, Math.round((progressEvent.loaded / progressEvent.total) * 100));
      onUploadProgress(pct);
    },
  });

  return data;
}

export async function analyzeImageApi({ file, prompt, onUploadProgress }) {
  return uploadVisualFile({
    endpoint: '/vision/analyze',
    file,
    prompt,
    onUploadProgress,
  });
}

export async function analyzeScreenApi({ file, prompt, onUploadProgress, signal }) {
  return uploadVisualFile({
    endpoint: '/vision/screen/analyze',
    file,
    prompt,
    onUploadProgress,
    signal,
  });
}

export async function analyzeCameraApi({ file, prompt, onUploadProgress, signal }) {
  return uploadVisualFile({
    endpoint: '/vision/camera/analyze',
    file,
    prompt,
    onUploadProgress,
    signal,
  });
}

export const WATCH_CONDITION_TYPES = [
  { value: 'NEW_OBJECT_APPEARS', label: 'New Object Appears', supportsTarget: true },
  { value: 'OBJECT_DISAPPEARS', label: 'Object Disappears', supportsTarget: true },
  { value: 'SIGNIFICANT_SCENE_CHANGE', label: 'Significant Scene Change', supportsTarget: false },
  { value: 'VISIBLE_TEXT_CHANGED', label: 'Visible Text Changes', supportsTarget: true },
];

const UNSAFE_WATCH_PATTERN =
  /\b(face\s*id|facial\s*recognition|recognize\s+person|identify\s+person|who\s+is|person['’]?s?\s+name|biometric|gender|ethnicity|race|religion|age\s+of\s+person|emotion|mood|track\s+employee|spy)\b/i;

export function validateWatchConditionDraft({ label = '', targetObject = '', type = '' } = {}) {
  if (!WATCH_CONDITION_TYPES.some((t) => t.value === type)) {
    return { valid: false, error: 'Select a valid watch condition type.' };
  }
  if (UNSAFE_WATCH_PATTERN.test(label) || UNSAFE_WATCH_PATTERN.test(targetObject)) {
    return {
      valid: false,
      error:
        'Biometric, identity, or personal-attribute watch conditions are prohibited for privacy.',
    };
  }
  return { valid: true, error: '' };
}

export async function analyzeCameraMonitorFrameApi({
  file,
  previousObservation = null,
  recentObservations = null,
  watchConditions = null,
  previousAlertState = null,
  signal,
} = {}) {
  const formData = new FormData();
  formData.append('image', file);
  if (previousObservation) {
    formData.append('previousObservation', JSON.stringify(previousObservation));
  }
  if (Array.isArray(recentObservations) && recentObservations.length > 0) {
    formData.append('recentObservations', JSON.stringify(recentObservations.slice(-7)));
  }
  if (Array.isArray(watchConditions) && watchConditions.length > 0) {
    formData.append('watchConditions', JSON.stringify(watchConditions));
  }
  if (previousAlertState && typeof previousAlertState === 'object') {
    formData.append('previousAlertState', JSON.stringify(previousAlertState));
  }

  const { data } = await apiClient.post('/vision/camera/monitor/frame', formData, {
    headers: { 'Content-Type': undefined },
    timeout: 45000,
    signal,
  });
  return data;
}

export async function evaluateCameraTemporalIntelligenceApi({
  recentObservations = [],
  watchConditions = [],
  previousAlertState = {},
  useGemini = false,
  staleThresholdMs = 60000,
  signal,
} = {}) {
  const { data } = await apiClient.post(
    '/vision/camera/monitor/intelligence',
    { recentObservations, watchConditions, previousAlertState, useGemini, staleThresholdMs },
    { timeout: 45000, signal }
  );
  return data;
}

export async function askCameraSceneQuestionApi({
  question,
  recentObservations = [],
  staleThresholdMs = 60000,
  signal,
} = {}) {
  const { data } = await apiClient.post(
    '/vision/camera/question',
    { question, recentObservations, staleThresholdMs },
    { timeout: 45000, signal }
  );
  return data;
}

export async function askVisionFollowUpApi({ historyId, question }) {
  const { data } = await apiClient.post(
    '/vision/ask',
    { historyId, question },
    { timeout: 45000 }
  );
  return data;
}

export async function fetchVisionHistoryApi(sourceType = 'ALL') {
  const params = {};
  if (sourceType && sourceType !== 'ALL') {
    params.sourceType = sourceType;
  }
  const { data } = await apiClient.get('/vision/history', { params });
  return data?.history || [];
}

export async function fetchVisionHistoryByIdApi(id) {
  const { data } = await apiClient.get(`/vision/history/${id}`);
  return data?.record;
}

export async function deleteVisionHistoryApi(id) {
  const { data } = await apiClient.delete(`/vision/history/${id}`);
  return data;
}

export function isScreenCaptureSupported() {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

export function mapDisplayMediaError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Screen capture permission was denied. Click Start Screen Capture and choose a screen, window, or tab when prompted.';
  }
  if (name === 'AbortError') {
    return 'Screen source selection was cancelled.';
  }
  if (name === 'NotSupportedError') {
    return 'Screen capture is not supported in this browser or context (requires HTTPS or localhost).';
  }
  if (name === 'NotFoundError') {
    return 'No screen or display capture source was available.';
  }
  return err?.message || 'Unable to start browser screen capture.';
}

export function isCameraSupported() {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function mapCameraMediaError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in your browser site settings and click Start Camera again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera device was detected. Connect or enable a webcam and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera is currently busy or locked by another application.';
  }
  if (name === 'OverconstrainedError') {
    return 'Camera does not support the requested resolution constraints.';
  }
  if (name === 'AbortError') {
    return 'Camera initialization was aborted.';
  }
  if (name === 'NotSupportedError' || name === 'SecurityError') {
    return 'Camera access requires a secure browser context (HTTPS or localhost).';
  }
  return err?.message || 'Unable to access browser camera.';
}
