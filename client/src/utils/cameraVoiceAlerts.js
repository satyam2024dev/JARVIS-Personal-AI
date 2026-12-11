export const CAMERA_VOICE_ALERT_QUEUE_LIMIT = 8;
export const CAMERA_VOICE_ALERT_HISTORY_LIMIT = 20;

const PRIORITY_RANK = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const SPEAKABLE_EVENT_TYPES = new Set([
  'OBJECT_ENTERED',
  'OBJECT_LEFT',
  'ARRANGEMENT_CHANGED',
  'SIGNIFICANT_SCENE_CHANGE',
  'TEXT_CHANGED',
]);

function normalizeConfidence(value) {
  const confidence = String(value || '').toUpperCase();
  return ['HIGH', 'MEDIUM', 'LOW'].includes(confidence) ? confidence : 'LOW';
}

function isStaleEvidence(item) {
  return Boolean(item?.isStale) || (item?.limitations || []).some((limitation) => /stale/i.test(limitation));
}

function priorityOrder(item) {
  return PRIORITY_RANK[item.priority] || 0;
}

export function createVisualVoiceAlert(event, { latestObservationTimestamp = '' } = {}) {
  if (!event?.eventId || !SPEAKABLE_EVENT_TYPES.has(event.eventType) || event.isContinuing) return null;
  if (latestObservationTimestamp && event.firstObservedAt !== latestObservationTimestamp) return null;
  const confidence = normalizeConfidence(event.confidence);
  if (confidence === 'LOW' || isStaleEvidence(event)) return null;

  const rawDescription = String(event.description || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!rawDescription) return null;
  const description = event.eventType === 'TEXT_CHANGED'
    ? 'Visible text changed between sampled frames.'
    : rawDescription;
  const text = confidence === 'MEDIUM'
    ? `Possible visual change between sampled frames: ${description}`
    : `Visual event observed: ${description}`;
  const priority = confidence === 'HIGH' &&
    ['OBJECT_LEFT', 'SIGNIFICANT_SCENE_CHANGE'].includes(event.eventType)
    ? 'HIGH'
    : event.eventType === 'TEXT_CHANGED'
      ? 'LOW'
      : 'MEDIUM';

  return {
    id: `visual:${event.eventId}:${event.firstObservedAt}`,
    dedupeKey: `visual:${event.eventId}:${event.firstObservedAt}`,
    source: 'VISUAL_EVENT',
    priority,
    confidence,
    eventType: event.eventType,
    timestamp: event.firstObservedAt || new Date().toISOString(),
    text: text.slice(0, 280),
  };
}

export function createWatchVoiceAlert(alert) {
  if (!alert?.id || !alert?.eventId) return null;
  const confidence = normalizeConfidence(alert.confidence);
  if (confidence === 'LOW' || isStaleEvidence(alert)) return null;
  const eventType = String(alert.eventType || '').toUpperCase();
  if (!SPEAKABLE_EVENT_TYPES.has(eventType)) return null;

  const rawMessage = String(alert.message || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const message = eventType === 'TEXT_CHANGED'
    ? 'Visible text changed between sampled frames.'
    : rawMessage;
  if (!message) return null;

  const priority = confidence === 'HIGH' ? 'HIGH' : 'MEDIUM';
  const prefix = confidence === 'MEDIUM' ? 'Possible watch alert' : 'Watch alert';
  return {
    id: `watch:${alert.id}`,
    dedupeKey: `watch:${alert.conditionId}:${alert.eventId}`,
    source: 'WATCH_ALERT',
    priority,
    confidence,
    eventType,
    timestamp: alert.timestamp || new Date().toISOString(),
    text: `${prefix}: ${String(alert.conditionLabel || 'Condition matched').slice(0, 100)}. ${message}`.slice(0, 280),
  };
}

export function enqueueCameraVoiceAlert(queue = [], incoming, maxSize = CAMERA_VOICE_ALERT_QUEUE_LIMIT) {
  if (!incoming?.dedupeKey || queue.some((item) => item.dedupeKey === incoming.dedupeKey)) {
    return { queue, accepted: false, dropped: [] };
  }
  const boundedMax = Math.max(1, Math.min(CAMERA_VOICE_ALERT_QUEUE_LIMIT, Number(maxSize) || CAMERA_VOICE_ALERT_QUEUE_LIMIT));
  const ordered = [...queue, { ...incoming, queuedAt: Number(incoming.queuedAt) || Date.now() }]
    .sort((a, b) => priorityOrder(b) - priorityOrder(a) || a.queuedAt - b.queuedAt);
  const nextQueue = ordered.slice(0, boundedMax);
  const accepted = nextQueue.some((item) => item.dedupeKey === incoming.dedupeKey);
  return {
    queue: nextQueue,
    accepted,
    dropped: ordered.slice(boundedMax),
  };
}
