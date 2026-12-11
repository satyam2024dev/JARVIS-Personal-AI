import { useCallback, useEffect, useRef, useState } from 'react';
import {
  analyzeCameraMonitorFrameApi,
  evaluateCameraTemporalIntelligenceApi,
  isCameraSupported,
  mapCameraMediaError,
  validateWatchConditionDraft,
} from '../services/visionService';

export const MIN_SAMPLING_INTERVAL_MS = 4000;
export const MAX_SAMPLING_INTERVAL_MS = 60000;
export const DEFAULT_SAMPLING_INTERVAL_MS = 6000;
export const MAX_MONITOR_OBSERVATIONS = 20;
export const MAX_MONITOR_SESSION_MS = 5 * 60 * 1000;
export const MAX_MONITOR_FRAME_DIM = 1024;
export const MAX_MONITOR_FRAME_BYTES = 2 * 1024 * 1024;
export const STALE_OBSERVATION_MS = 60000;
export const MIN_WATCH_COOLDOWN_MS = 10000;
const MAX_WATCH_CONDITIONS = 10;
const MAX_CONSECUTIVE_ERRORS = 3;
const MAX_SESSION_EVENT_HISTORY = 100;
const MAX_SESSION_ALERT_HISTORY = 100;

function mergeVisualEventHistory(previousEvents, incomingEvents) {
  const eventsByKey = new Map();
  for (const event of [...previousEvents, ...incomingEvents]) {
    if (!event || typeof event !== 'object') continue;
    const key = [event.eventType, event.targetObject || '', event.firstObservedAt || event.lastObservedAt || ''].join('|');
    const previous = eventsByKey.get(key);
    eventsByKey.set(key, previous ? { ...previous, ...event } : event);
  }
  return [...eventsByKey.values()]
    .sort((a, b) => (Date.parse(b.lastObservedAt || b.firstObservedAt || '') || 0) - (Date.parse(a.lastObservedAt || a.firstObservedAt || '') || 0))
    .slice(0, MAX_SESSION_EVENT_HISTORY);
}

function stopMediaStream(stream) {
  for (const track of stream?.getTracks?.() || []) {
    try {
      track.onended = null;
      track.stop();
    } catch {
      // Continue stopping the remaining tracks if one track fails to stop.
    }
  }
}

export function clampSamplingIntervalMs(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num)) return DEFAULT_SAMPLING_INTERVAL_MS;
  return Math.min(MAX_SAMPLING_INTERVAL_MS, Math.max(MIN_SAMPLING_INTERVAL_MS, Math.round(num)));
}

/**
 * Controlled frame-sampling & temporal scene intelligence hook (7D-B + 7D-C).
 * Manages getUserMedia tracks, single-flight sampling, watch condition alerts,
 * deduplication/cooldowns, session caps, and cleanup.
 */
export function useCameraMonitor({
  maxObservations = MAX_MONITOR_OBSERVATIONS,
  maxSessionDurationMs = MAX_MONITOR_SESSION_MS,
  onWatchAlerts = null,
} = {}) {
  const supported = isCameraSupported();

  const [monitorState, setMonitorState] = useState(supported ? 'IDLE' : 'UNSUPPORTED');
  const [samplingIntervalMs, setSamplingIntervalState] = useState(DEFAULT_SAMPLING_INTERVAL_MS);
  const [isProcessingFrame, setIsProcessingFrame] = useState(false);
  const [isSynthesizingTemporal, setIsSynthesizingTemporal] = useState(false);

  const [observations, setObservations] = useState([]);
  const [temporalSummary, setTemporalSummary] = useState(null);
  const [visualEvents, setVisualEvents] = useState([]);
  const [visualEventHistory, setVisualEventHistory] = useState([]);
  const [watchConditions, setWatchConditions] = useState([]);
  const [watchAlerts, setWatchAlerts] = useState([]);
  const [suppressedAlertCount, setSuppressedAlertCount] = useState(0);
  const [sessionStartedAt, setSessionStartedAt] = useState(null);
  const [sessionEndedAt, setSessionEndedAt] = useState(null);

  const [skippedFrames, setSkippedFrames] = useState(0);
  const [deviceInfo, setDeviceInfo] = useState('');
  const [limitNotice, setLimitNotice] = useState('');
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraStartRef = useRef(null);
  const timerRef = useRef(null);
  const inFlightRef = useRef(false);
  const abortRef = useRef(null);
  const temporalAbortRef = useRef(null);
  const sessionStartRef = useRef(null);
  const observationsRef = useRef([]);
  const watchConditionsRef = useRef([]);
  const alertStateRef = useRef({});
  const onWatchAlertsRef = useRef(onWatchAlerts);
  const consecutiveErrorsRef = useRef(0);
  const samplingIntervalRef = useRef(DEFAULT_SAMPLING_INTERVAL_MS);
  const monitorStateRef = useRef(monitorState);
  const mountedRef = useRef(true);

  useEffect(() => {
    onWatchAlertsRef.current = onWatchAlerts;
  }, [onWatchAlerts]);

  const effectiveMaxObs = Math.min(
    MAX_MONITOR_OBSERVATIONS,
    Math.max(1, Number(maxObservations) || MAX_MONITOR_OBSERVATIONS)
  );
  const effectiveMaxDurationMs = Math.max(1000, Number(maxSessionDurationMs) || MAX_MONITOR_SESSION_MS);

  const setSamplingIntervalMs = useCallback((nextMs) => {
    const clamped = clampSamplingIntervalMs(nextMs);
    samplingIntervalRef.current = clamped;
    setSamplingIntervalState(clamped);
  }, []);

  const clearSampleTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) setDeviceInfo('');
  }, []);

  const abortPendingRequest = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (temporalAbortRef.current) {
      temporalAbortRef.current.abort();
      temporalAbortRef.current = null;
    }
    inFlightRef.current = false;
    if (mountedRef.current) {
      setIsProcessingFrame(false);
      setIsSynthesizingTemporal(false);
    }
  }, []);

  const stopWithReason = useCallback(
    (nextState, notice = '', errorMsg = '') => {
      if (['MONITORING', 'PAUSED'].includes(monitorStateRef.current)) {
        setSessionEndedAt(new Date().toISOString());
      }
      if (cameraStartRef.current) {
        cameraStartRef.current.cancelled = true;
        cameraStartRef.current = null;
      }
      clearSampleTimer();
      abortPendingRequest();
      stopTracks();
      monitorStateRef.current = nextState;
      if (mountedRef.current) {
        setMonitorState(nextState);
        if (notice) setLimitNotice(notice);
        if (errorMsg) setError(errorMsg);
      }
    },
    [abortPendingRequest, clearSampleTimer, stopTracks]
  );

  // Session-scoped Watch Condition management (7D-C)
  const addWatchCondition = useCallback((draft) => {
    const check = validateWatchConditionDraft(draft);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    if (watchConditionsRef.current.length >= MAX_WATCH_CONDITIONS) {
      return {
        ok: false,
        error: `Maximum ${MAX_WATCH_CONDITIONS} session watch conditions reached.`,
      };
    }
    const rawCd = Number(draft.cooldownMs);
    const nextItem = {
      id: `watch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: draft.type,
      label: (draft.label || draft.type).trim().slice(0, 120),
      targetObject: (draft.targetObject || '').trim().slice(0, 100),
      enabled: true,
      cooldownMs: Number.isFinite(rawCd)
        ? Math.max(MIN_WATCH_COOLDOWN_MS, Math.min(300000, Math.round(rawCd)))
        : 30000,
    };
    const nextList = [...watchConditionsRef.current, nextItem];
    watchConditionsRef.current = nextList;
    setWatchConditions(nextList);
    return { ok: true, condition: nextItem };
  }, []);

  const updateWatchCondition = useCallback((id, patch) => {
    const existing = watchConditionsRef.current.find((c) => c.id === id);
    if (!existing) return { ok: false, error: 'Watch condition not found.' };
    const candidate = { ...existing, ...patch };
    const check = validateWatchConditionDraft(candidate);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    const nextList = watchConditionsRef.current.map((c) =>
      c.id === id
        ? {
            ...candidate,
            cooldownMs: Math.max(
              MIN_WATCH_COOLDOWN_MS,
              Math.min(300000, Number(candidate.cooldownMs) || 30000)
            ),
          }
        : c
    );
    watchConditionsRef.current = nextList;
    setWatchConditions(nextList);
    return { ok: true };
  }, []);

  const toggleWatchCondition = useCallback((id) => {
    const nextList = watchConditionsRef.current.map((c) =>
      c.id === id ? { ...c, enabled: !c.enabled } : c
    );
    watchConditionsRef.current = nextList;
    setWatchConditions(nextList);
  }, []);

  const removeWatchCondition = useCallback((id) => {
    const nextList = watchConditionsRef.current.filter((c) => c.id !== id);
    watchConditionsRef.current = nextList;
    setWatchConditions(nextList);
  }, []);

  const dismissWatchAlert = useCallback((alertId) => {
    setWatchAlerts((prev) => prev.filter((a) => a.id !== alertId));
  }, []);

  const clearWatchAlerts = useCallback(() => {
    setWatchAlerts([]);
  }, []);

  const sampleSingleFrame = useCallback(async () => {
    if (!mountedRef.current || monitorStateRef.current !== 'MONITORING') return;

    if (
      sessionStartRef.current &&
      Date.now() - sessionStartRef.current >= effectiveMaxDurationMs
    ) {
      stopWithReason(
        'LIMIT_REACHED',
        `Maximum monitoring duration (${Math.round(effectiveMaxDurationMs / 1000)}s) reached. Monitoring stopped cleanly.`
      );
      return;
    }

    const completedCount = observationsRef.current.filter((o) => o.status === 'COMPLETED').length;
    if (completedCount >= effectiveMaxObs) {
      stopWithReason(
        'LIMIT_REACHED',
        `Session limit reached (${completedCount}/${effectiveMaxObs} observations). Start a new session to continue.`
      );
      return;
    }

    if (inFlightRef.current) {
      setSkippedFrames((prev) => prev + 1);
      return;
    }

    const video = videoRef.current;
    if (!video || !streamRef.current) return;

    const rawW = Number(video.videoWidth) || 0;
    const rawH = Number(video.videoHeight) || 0;
    if (rawW < 16 || rawH < 16) return;

    const scaleRatio = Math.min(1, MAX_MONITOR_FRAME_DIM / Math.max(rawW, rawH));
    const targetW = Math.max(16, Math.round(rawW * scaleRatio));
    const targetH = Math.max(16, Math.round(rawH * scaleRatio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, targetW, targetH);

    const toBlobAsync = (type, quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, type, quality));

    let blob = await toBlobAsync('image/jpeg', 0.8);
    if (blob && blob.size > MAX_MONITOR_FRAME_BYTES) {
      blob = await toBlobAsync('image/jpeg', 0.62);
    }
    if (!blob || blob.size === 0 || blob.size > MAX_MONITOR_FRAME_BYTES) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;
    setIsProcessingFrame(true);

    const completedPrior = observationsRef.current
      .filter((o) => o.status === 'COMPLETED')
      .slice(0, 7)
      .reverse();

    const lastSuccessful =
      completedPrior.length > 0 ? completedPrior[completedPrior.length - 1] : null;

    const previousObservation = lastSuccessful
      ? {
          timestamp: lastSuccessful.timestamp,
          description: lastSuccessful.description || lastSuccessful.summary,
          objects: lastSuccessful.objects || [],
        }
      : null;

    try {
      const file = new File([blob], `monitor-frame-${Date.now()}.jpg`, {
        type: 'image/jpeg',
      });
      const res = await analyzeCameraMonitorFrameApi({
        file,
        previousObservation,
        recentObservations: completedPrior,
        watchConditions: watchConditionsRef.current,
        previousAlertState: alertStateRef.current,
        signal: controller.signal,
      });

      if (!mountedRef.current || monitorStateRef.current !== 'MONITORING') return;

      consecutiveErrorsRef.current = 0;
      const nextObs = {
        ...res.observation,
        id: `obs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      };
      const updatedList = [nextObs, ...observationsRef.current].slice(0, effectiveMaxObs);
      observationsRef.current = updatedList;
      setObservations(updatedList);
      setError('');

      if (res.temporalSummary) {
        setTemporalSummary(res.temporalSummary);
      }
      if (Array.isArray(res.events)) {
        setVisualEvents(res.events.slice(0, 20));
        setVisualEventHistory((previous) => mergeVisualEventHistory(previous, res.events));
      }
      if (res.nextAlertState) {
        alertStateRef.current = res.nextAlertState;
      }
      if (typeof res.suppressedCount === 'number' && res.suppressedCount > 0) {
        setSuppressedAlertCount((prev) => prev + res.suppressedCount);
      }
      if (Array.isArray(res.triggeredAlerts) && res.triggeredAlerts.length > 0) {
        const alertsWithCooldown = res.triggeredAlerts.map((alert) => ({
          ...alert,
          severity: ['HIGH', 'MEDIUM', 'LOW'].includes(String(alert.confidence || '').toUpperCase())
            ? String(alert.confidence).toUpperCase()
            : 'MEDIUM',
          cooldownMs:
            watchConditionsRef.current.find((condition) => condition.id === alert.conditionId)?.cooldownMs || 0,
        }));
        setWatchAlerts((previous) => [...alertsWithCooldown, ...previous].slice(0, MAX_SESSION_ALERT_HISTORY));
        onWatchAlertsRef.current?.(alertsWithCooldown);
      }

      const newCompleted = updatedList.filter((o) => o.status === 'COMPLETED').length;
      if (newCompleted >= effectiveMaxObs) {
        stopWithReason(
          'LIMIT_REACHED',
          `Session limit reached (${newCompleted}/${effectiveMaxObs} observations). Monitoring stopped cleanly.`
        );
      }
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || !mountedRef.current) return;

      const msg =
        err?.response?.data?.message || err?.message || 'Frame analysis request failed.';
      consecutiveErrorsRef.current += 1;

      const errEntry = {
        id: `obs_err_${Date.now()}`,
        timestamp: new Date().toISOString(),
        status: 'FAILED',
        summary: msg,
        description: msg,
        objects: [],
        persistentObjects: [],
        newlyObservedObjects: [],
        disappearedObjects: [],
        visibleText: '',
        limitations: [],
      };
      const updatedErrList = [errEntry, ...observationsRef.current].slice(0, effectiveMaxObs);
      observationsRef.current = updatedErrList;
      setObservations(updatedErrList);
      setError(msg);

      if (consecutiveErrorsRef.current >= MAX_CONSECUTIVE_ERRORS) {
        clearSampleTimer();
        monitorStateRef.current = 'PAUSED';
        setMonitorState('PAUSED');
        setLimitNotice(
          `Monitoring paused automatically after ${MAX_CONSECUTIVE_ERRORS} consecutive analysis failures.`
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      inFlightRef.current = false;
      if (mountedRef.current) {
        setIsProcessingFrame(false);
      }
    }
  }, [clearSampleTimer, effectiveMaxDurationMs, effectiveMaxObs, stopWithReason]);

  const synthesizeTemporalBrief = useCallback(async (staleThresholdMs = STALE_OBSERVATION_MS) => {
    const completed = observationsRef.current
      .filter((o) => o.status === 'COMPLETED')
      .slice(0, 8)
      .reverse();

    temporalAbortRef.current?.abort();
    const controller = new AbortController();
    temporalAbortRef.current = controller;
    setIsSynthesizingTemporal(true);
    setError('');

    try {
      const res = await evaluateCameraTemporalIntelligenceApi({
        recentObservations: completed,
        watchConditions: watchConditionsRef.current,
        previousAlertState: alertStateRef.current,
        useGemini: completed.length > 0,
        staleThresholdMs,
        signal: controller.signal,
      });

      if (!mountedRef.current) return;
      if (res.temporalSummary) setTemporalSummary(res.temporalSummary);
      if (Array.isArray(res.events)) {
        setVisualEvents(res.events.slice(0, 20));
        setVisualEventHistory((previous) => mergeVisualEventHistory(previous, res.events));
      }
      if (res.geminiError) {
        setError(`AI Temporal Summary fallback active: ${res.geminiError}`);
      }
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED' && mountedRef.current) {
        setError(
          err?.response?.data?.message || err?.message || 'Unable to generate temporal scene brief.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsSynthesizingTemporal(false);
      }
    }
  }, []);

  const startTicker = useCallback(() => {
    clearSampleTimer();
    timerRef.current = setInterval(() => {
      sampleSingleFrame();
    }, samplingIntervalRef.current);
  }, [clearSampleTimer, sampleSingleFrame]);

  const startMonitoring = useCallback(async () => {
    if (
      cameraStartRef.current ||
      monitorStateRef.current === 'REQUESTING' ||
      monitorStateRef.current === 'PAUSED'
    ) {
      return false;
    }
    if (monitorStateRef.current === 'MONITORING') return true;

    if (!isCameraSupported()) {
      monitorStateRef.current = 'UNSUPPORTED';
      if (mountedRef.current) {
        setMonitorState('UNSUPPORTED');
        setError('This browser does not support navigator.mediaDevices.getUserMedia.');
      }
      return false;
    }

    setError('');
    setLimitNotice('');
    clearSampleTimer();
    abortPendingRequest();
    stopTracks();

    const startRequest = { cancelled: false };
    cameraStartRef.current = startRequest;
    monitorStateRef.current = 'REQUESTING';
    setMonitorState('REQUESTING');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });

      // getUserMedia cannot be aborted consistently across browsers. If this request
      // was cancelled while permission was pending, immediately release its stream.
      if (
        !mountedRef.current ||
        startRequest.cancelled ||
        cameraStartRef.current !== startRequest
      ) {
        stopMediaStream(stream);
        return false;
      }
      cameraStartRef.current = null;
      streamRef.current = stream;

      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        stopWithReason('IDLE', '', 'Camera stream contained no video track.');
        return false;
      }

      const settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
      setDeviceInfo(
        settings.width && settings.height
          ? `${settings.width}×${settings.height} · Interval ${(samplingIntervalRef.current / 1000).toFixed(0)}s`
          : `Interval ${(samplingIntervalRef.current / 1000).toFixed(0)}s`
      );

      videoTrack.onended = () => {
        stopWithReason(
          'IDLE',
          '',
          'Camera disconnected or stream ended. Monitoring stopped safely.'
        );
      };

      sessionStartRef.current = Date.now();
      setSessionStartedAt(new Date(sessionStartRef.current).toISOString());
      setSessionEndedAt(null);
      observationsRef.current = [];
      alertStateRef.current = {};
      consecutiveErrorsRef.current = 0;
      setObservations([]);
      setTemporalSummary(null);
      setVisualEvents([]);
      setVisualEventHistory([]);
      setWatchAlerts([]);
      setSuppressedAlertCount(0);
      setSkippedFrames(0);

      monitorStateRef.current = 'MONITORING';
      setMonitorState('MONITORING');

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      if (
        !mountedRef.current ||
        monitorStateRef.current !== 'MONITORING' ||
        streamRef.current !== stream
      ) {
        return false;
      }

      startTicker();
      setTimeout(() => {
        if (mountedRef.current && monitorStateRef.current === 'MONITORING') {
          sampleSingleFrame();
        }
      }, 250);
      return true;
    } catch (err) {
      if (mountedRef.current && !startRequest.cancelled && monitorStateRef.current === 'REQUESTING') {
        stopWithReason('IDLE', '', mapCameraMediaError(err));
      }
      return false;
    } finally {
      if (cameraStartRef.current === startRequest) {
        cameraStartRef.current = null;
      }
    }
  }, [abortPendingRequest, clearSampleTimer, sampleSingleFrame, startTicker, stopTracks, stopWithReason]);

  const pauseMonitoring = useCallback(() => {
    if (monitorStateRef.current !== 'MONITORING') return;
    clearSampleTimer();
    abortPendingRequest();
    monitorStateRef.current = 'PAUSED';
    setMonitorState('PAUSED');
  }, [abortPendingRequest, clearSampleTimer]);

  const resumeMonitoring = useCallback(() => {
    if (monitorStateRef.current !== 'PAUSED' || !streamRef.current) return;
    const completedCount = observationsRef.current.filter((o) => o.status === 'COMPLETED').length;
    if (completedCount >= effectiveMaxObs) {
      stopWithReason(
        'LIMIT_REACHED',
        `Session limit reached (${completedCount}/${effectiveMaxObs} observations). Start a new session to continue.`
      );
      return;
    }
    setError('');
    setLimitNotice('');
    consecutiveErrorsRef.current = 0;
    monitorStateRef.current = 'MONITORING';
    setMonitorState('MONITORING');
    startTicker();
    sampleSingleFrame();
  }, [effectiveMaxObs, sampleSingleFrame, startTicker, stopWithReason]);

  const stopMonitoring = useCallback(() => {
    stopWithReason('STOPPED');
  }, [stopWithReason]);

  const clearSessionHistory = useCallback(() => {
    observationsRef.current = [];
    alertStateRef.current = {};
    setObservations([]);
    setTemporalSummary(null);
    setVisualEvents([]);
    setVisualEventHistory([]);
    setWatchAlerts([]);
    setSuppressedAlertCount(0);
    setSkippedFrames(0);
    setLimitNotice('');
    setError('');
    if (!['MONITORING', 'PAUSED'].includes(monitorStateRef.current)) {
      sessionStartRef.current = null;
      setSessionStartedAt(null);
      setSessionEndedAt(null);
    }
  }, []);

  useEffect(() => {
    if (monitorState === 'MONITORING') {
      startTicker();
    }
  }, [monitorState, samplingIntervalMs, startTicker]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (cameraStartRef.current) {
        cameraStartRef.current.cancelled = true;
        cameraStartRef.current = null;
      }
      clearSampleTimer();
      abortPendingRequest();
      stopTracks();
    };
  }, [abortPendingRequest, clearSampleTimer, stopTracks]);

  const latestObservation = observations.find((o) => o.status === 'COMPLETED') || null;
  const completedCount = observations.filter((o) => o.status === 'COMPLETED').length;

  return {
    supported,
    videoRef,
    monitorState,
    samplingIntervalMs,
    setSamplingIntervalMs,
    isProcessingFrame,
    isSynthesizingTemporal,
    observations,
    latestObservation,
    temporalSummary,
    visualEvents,
    visualEventHistory,
    watchConditions,
    watchAlerts,
    suppressedAlertCount,
    sessionStartedAt,
    sessionEndedAt,
    completedCount,
    maxObservations: effectiveMaxObs,
    skippedFrames,
    deviceInfo,
    limitNotice,
    error,
    clearError: () => setError(''),
    startMonitoring,
    pauseMonitoring,
    resumeMonitoring,
    stopMonitoring,
    clearSessionHistory,
    addWatchCondition,
    updateWatchCondition,
    toggleWatchCondition,
    removeWatchCondition,
    dismissWatchAlert,
    clearWatchAlerts,
    synthesizeTemporalBrief,
  };
}
