export const MAX_SESSION_REPORT_OBSERVATIONS = 20;
export const MAX_SESSION_REPORT_EVENTS = 100;
export const MAX_SESSION_REPORT_ALERTS = 100;
export const MAX_SESSION_REPORT_WATCH_CONDITIONS = 10;

function safeArray(value, limit) {
  return Array.isArray(value) ? value.slice(0, limit) : [];
}

function timestampMs(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : null;
}

export function buildCameraSessionReport({
  observations = [],
  visualEvents = [],
  watchConditions = [],
  watchAlerts = [],
  suppressedAlertCount = 0,
  temporalSummary = null,
  sessionStartedAt = null,
  sessionEndedAt = null,
  nowMs = Date.now(),
} = {}) {
  const boundedObservations = safeArray(observations, MAX_SESSION_REPORT_OBSERVATIONS).reverse();
  const boundedEvents = safeArray(visualEvents, MAX_SESSION_REPORT_EVENTS);
  const boundedAlerts = safeArray(watchAlerts, MAX_SESSION_REPORT_ALERTS);
  const boundedConditions = safeArray(watchConditions, MAX_SESSION_REPORT_WATCH_CONDITIONS);
  const completed = boundedObservations.filter((item) => item?.status === 'COMPLETED');
  const failed = boundedObservations.filter((item) => item?.status === 'FAILED');
  const uniqueObjects = new Set();
  for (const observation of completed) {
    for (const object of safeArray(observation?.objects, 30)) {
      if (typeof object === 'string' && object.trim()) uniqueObjects.add(object.trim().toLowerCase());
    }
  }
  const startMs = timestampMs(sessionStartedAt);
  const endMs = timestampMs(sessionEndedAt) ?? nowMs;
  const durationMs = startMs === null ? 0 : Math.max(0, endMs - startMs);

  return {
    schemaVersion: 1,
    exportedAt: new Date(nowMs).toISOString(),
    privacy: {
      rawCameraFramesIncluded: false,
      storage: 'This report is generated locally after an explicit export action.',
    },
    session: {
      startedAt: sessionStartedAt,
      endedAt: sessionEndedAt,
      durationMs,
      status: sessionEndedAt ? 'ENDED' : sessionStartedAt ? 'ACTIVE' : 'NOT_STARTED',
    },
    statistics: {
      observationCount: boundedObservations.length,
      completedObservationCount: completed.length,
      failedObservationCount: failed.length,
      uniqueObjectCount: uniqueObjects.size,
      visualEventCount: boundedEvents.length,
      sceneChangeCount: boundedEvents.filter((event) =>
        ['SIGNIFICANT_SCENE_CHANGE', 'ARRANGEMENT_CHANGED', 'TEXT_CHANGED'].includes(event?.eventType)
      ).length,
      alertCount: boundedAlerts.length,
      suppressedAlertCount: Math.max(0, Number(suppressedAlertCount) || 0),
      watchConditionCount: boundedConditions.length,
    },
    sceneSummary: temporalSummary && typeof temporalSummary === 'object'
      ? {
          summary: String(temporalSummary.summary || '').slice(0, 1500),
          directObservations: safeArray(temporalSummary.directObservations, 8)
            .filter((item) => typeof item === 'string')
            .map((item) => item.slice(0, 350)),
          inferredExplanations: safeArray(temporalSummary.inferredExplanations, 8)
            .filter((item) => typeof item === 'string')
            .map((item) => item.slice(0, 350)),
          uncertainties: safeArray(temporalSummary.uncertainties, 12)
            .filter((item) => typeof item === 'string')
            .map((item) => item.slice(0, 350)),
          model: String(temporalSummary.model || '').slice(0, 80),
        }
      : null,
    observations: boundedObservations,
    visualEvents: boundedEvents,
    watchConditions: boundedConditions,
    alerts: boundedAlerts,
  };
}

function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildCameraSessionCsv(report) {
  const rows = [['record_type', 'timestamp', 'type', 'severity', 'confidence', 'details']];
  if (report?.sceneSummary?.summary) {
    rows.push(['session_summary', report.session?.startedAt, 'TEMPORAL_SUMMARY', '', report.sceneSummary.model, report.sceneSummary.summary]);
  }
  for (const observation of safeArray(report?.observations, MAX_SESSION_REPORT_OBSERVATIONS)) {
    rows.push([
      'observation',
      observation.timestamp,
      observation.status,
      '',
      observation.confidence,
      observation.description || observation.summary,
    ]);
  }
  for (const event of safeArray(report?.visualEvents, MAX_SESSION_REPORT_EVENTS)) {
    rows.push([
      'visual_event',
      event.firstObservedAt,
      event.eventType,
      '',
      event.confidence,
      event.description,
    ]);
  }
  for (const alert of safeArray(report?.alerts, MAX_SESSION_REPORT_ALERTS)) {
    rows.push([
      'alert',
      alert.timestamp,
      alert.conditionType,
      alert.severity,
      alert.confidence,
      alert.message,
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadCameraSessionReport(format, report, now = new Date()) {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) return false;
  const isCsv = format === 'csv';
  const contents = isCsv ? buildCameraSessionCsv(report) : JSON.stringify(report, null, 2);
  const mimeType = isCsv ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
  const blobUrl = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const anchor = document.createElement('a');
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  anchor.href = blobUrl;
  anchor.download = `jarvis-camera-session-${stamp}.${isCsv ? 'csv' : 'json'}`;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(blobUrl);
  }
  return true;
}
