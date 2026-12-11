import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Clock,
  Eye,
  History,
  Loader2,
  Mic,
  MicOff,
  MessageSquare,
  Pause,
  Play,
  Send,
  Sparkles,
  Square,
  Trash2,
  VideoOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAssistant } from '../hooks/useAssistant';
import { ASSISTANT_STATES } from '../services/assistantConfig';
import {
  MIN_SAMPLING_INTERVAL_MS,
  STALE_OBSERVATION_MS,
  useCameraMonitor,
} from '../hooks/useCameraMonitor';
import { askCameraSceneQuestionApi } from '../services/visionService';
import { formatMessageTime } from '../utils/dateFormatter';
import { normalizeMarkdownContent, sanitizeMarkdownUrl } from '../utils/markdown';
import CameraSessionDashboard from './CameraSessionDashboard';
import {
  CAMERA_VOICE_ALERT_HISTORY_LIMIT,
  createVisualVoiceAlert,
  createWatchVoiceAlert,
  enqueueCameraVoiceAlert,
} from '../utils/cameraVoiceAlerts';

const INTERVAL_OPTIONS = [
  { value: 4000, label: '4s (Min)' },
  { value: 6000, label: '6s (Default)' },
  { value: 10000, label: '10s' },
  { value: 15000, label: '15s' },
];

const SCENE_QUICK_QUESTIONS = [
  'What objects are visible?',
  'Describe the current setup',
  'Is there any readable text?',
  'What changed since the previous observation?',
];

export default function CameraMonitoringView({ monitorConfig = {} }) {
  const {
    pushToast,
    speakText,
    stopSpeaking,
    status: assistantStatus,
    speechRecognitionSupported,
    speechSynthesisSupported,
    isSpeakingAudio,
    voiceError,
    voicePermissionDenied,
    startListening,
    stopListening,
    pendingVoiceVisionCommand,
    voiceVisionNotice,
    clearVoiceVisionNotice,
    registerCameraVoiceController,
    updateCameraSessionSnapshot,
    confirmPendingVoiceVisionCommand,
    cancelPendingVoiceVisionCommand,
  } = useAssistant();
  const {
    maxObservations,
    maxSessionDurationMs,
    staleThresholdMs = STALE_OBSERVATION_MS,
  } = monitorConfig;

  const {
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
    clearError,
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
  } = useCameraMonitor({
    maxObservations,
    maxSessionDurationMs,
    onWatchAlerts: (alerts) => {
      for (const al of alerts.slice(0, 2)) {
        pushToast({
          title: `Watch Alert: ${al.conditionLabel}`,
          message: al.message,
          category: 'SYSTEM',
          priority: 'HIGH',
        });
      }
      watchAlertHandlerRef.current(alerts);
    },
  });

  const [sceneQuestion, setSceneQuestion] = useState('');
  const [isAskingScene, setIsAskingScene] = useState(false);
  const [sceneAnswers, setSceneAnswers] = useState([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [voiceAlertsEnabled, setVoiceAlertsEnabled] = useState(false);
  const [voiceAlertsMuted, setVoiceAlertsMuted] = useState(false);
  const [voiceAlertQueue, setVoiceAlertQueue] = useState([]);
  const [spokenVoiceAlerts, setSpokenVoiceAlerts] = useState([]);
  const [voiceAlertNotice, setVoiceAlertNotice] = useState('');
  const questionAbortRef = useRef(null);
  const questionInFlightRef = useRef(false);
  const mountedRef = useRef(false);
  const voiceAlertQueueRef = useRef([]);
  const watchAlertHandlerRef = useRef(() => {});
  const seenVoiceAlertKeysRef = useRef(new Set());
  const seenVisualEventKeysRef = useRef(new Set());
  const watchEventIdsRef = useRef(new Set());
  const activeSpokenAlertRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    const t = setInterval(() => setNowMs(Date.now()), 5000);
    return () => {
      mountedRef.current = false;
      clearInterval(t);
      questionAbortRef.current?.abort();
      if (activeSpokenAlertRef.current) {
        activeSpokenAlertRef.current = null;
        stopSpeaking();
      }
    };
  }, [stopSpeaking]);

  const latestAgeMs =
    latestObservation?.timestamp && Number.isFinite(Date.parse(latestObservation.timestamp))
      ? Math.max(0, nowMs - Date.parse(latestObservation.timestamp))
      : null;
  const isLatestStale = latestAgeMs !== null && latestAgeMs > staleThresholdMs;

  const rememberSpokenAlert = useCallback((alert, status) => {
    if (!mountedRef.current) return;
    setSpokenVoiceAlerts((previous) => [
      { ...alert, status, updatedAt: new Date().toISOString() },
      ...previous.filter((item) => item.id !== alert.id),
    ].slice(0, CAMERA_VOICE_ALERT_HISTORY_LIMIT));
  }, []);

  const enqueueVoiceAlert = useCallback((alert) => {
    if (!alert || !voiceAlertsEnabled || voiceAlertsMuted || monitorState !== 'MONITORING') return false;
    if (seenVoiceAlertKeysRef.current.has(alert.dedupeKey) ||
        activeSpokenAlertRef.current?.dedupeKey === alert.dedupeKey ||
        voiceAlertQueueRef.current.some((queued) => queued.dedupeKey === alert.dedupeKey)) return false;

    const result = enqueueCameraVoiceAlert(voiceAlertQueueRef.current, alert);
    voiceAlertQueueRef.current = result.queue;
    setVoiceAlertQueue(result.queue);
    if (!result.accepted) {
      setVoiceAlertNotice('The spoken alert queue is full; this lower-priority alert was omitted.');
    } else if (result.dropped.length > 0) {
      setVoiceAlertNotice('A higher-priority alert replaced a queued lower-priority announcement.');
    }
    return result.accepted;
  }, [monitorState, voiceAlertsEnabled, voiceAlertsMuted]);

  useEffect(() => {
    watchAlertHandlerRef.current = (alerts) => {
      for (const alert of alerts) {
        if (alert.eventId) {
          watchEventIdsRef.current.add(alert.eventId);
          if (watchEventIdsRef.current.size > 200) {
            watchEventIdsRef.current.delete(watchEventIdsRef.current.values().next().value);
          }
        }
        const announcement = createWatchVoiceAlert(alert);
        if (announcement) enqueueVoiceAlert(announcement);
      }
    };
  }, [enqueueVoiceAlert]);

  useEffect(() => {
    if (!sessionStartedAt) return;
    voiceAlertQueueRef.current = [];
    seenVoiceAlertKeysRef.current.clear();
    seenVisualEventKeysRef.current.clear();
    watchEventIdsRef.current.clear();
    activeSpokenAlertRef.current = null;
    queueMicrotask(() => {
      if (!mountedRef.current) return;
      setVoiceAlertQueue([]);
      setSpokenVoiceAlerts([]);
      setVoiceAlertNotice('');
    });
  }, [sessionStartedAt]);

  const clearQueuedVoiceAlerts = useCallback((status = 'CANCELLED') => {
    const pending = voiceAlertQueueRef.current;
    voiceAlertQueueRef.current = [];
    setVoiceAlertQueue([]);
    for (const alert of pending) rememberSpokenAlert(alert, status);
  }, [rememberSpokenAlert]);

  const cancelActiveVoiceAlert = useCallback(() => {
    const active = activeSpokenAlertRef.current;
    if (!active) return;
    activeSpokenAlertRef.current = null;
    rememberSpokenAlert(active, 'CANCELLED');
    stopSpeaking();
  }, [rememberSpokenAlert, stopSpeaking]);

  useEffect(() => {
    if (monitorState === 'MONITORING') return;
    queueMicrotask(() => {
      if (mountedRef.current) clearQueuedVoiceAlerts('CANCELLED');
    });
    cancelActiveVoiceAlert();
  }, [monitorState, clearQueuedVoiceAlerts, cancelActiveVoiceAlert]);

  useEffect(() => {
    const timestamp = latestObservation?.timestamp;
    if (!timestamp || latestObservation.status !== 'COMPLETED') return;
    for (const event of visualEvents) {
      const key = `visual:${event.eventId}:${event.firstObservedAt}`;
      if (seenVisualEventKeysRef.current.has(key)) continue;
      seenVisualEventKeysRef.current.add(key);
      if (seenVisualEventKeysRef.current.size > 200) {
        seenVisualEventKeysRef.current.delete(seenVisualEventKeysRef.current.values().next().value);
      }
      if (event.lastObservedAt !== timestamp || watchEventIdsRef.current.has(event.eventId)) continue;
      const announcement = createVisualVoiceAlert(event, { latestObservationTimestamp: timestamp });
      if (announcement) enqueueVoiceAlert(announcement);
    }
  }, [visualEvents, latestObservation, enqueueVoiceAlert]);

  useEffect(() => {
    if (!voiceAlertsEnabled || voiceAlertsMuted || monitorState !== 'MONITORING') return;
    if (!voiceAlertQueue.length) return;
    if (activeSpokenAlertRef.current) return;
    if (
      ['SPEAKING', 'THINKING', 'LISTENING'].includes(assistantStatus) ||
      isSpeakingAudio ||
      isAskingScene
    ) return;

    if (!speechSynthesisSupported) {
      const unsupported = voiceAlertQueueRef.current;
      voiceAlertQueueRef.current = [];
      queueMicrotask(() => {
        if (!mountedRef.current) return;
        setVoiceAlertQueue([]);
        setVoiceAlertNotice('Speech synthesis is not supported in this browser. Visual alerts remain available in the dashboard.');
      });
      for (const alert of unsupported) {
        seenVoiceAlertKeysRef.current.add(alert.dedupeKey);
        rememberSpokenAlert(alert, 'UNAVAILABLE');
      }
      return;
    }

    const [next, ...remaining] = voiceAlertQueueRef.current;
    if (!next) return;
    voiceAlertQueueRef.current = remaining;
    setVoiceAlertQueue(remaining);
    seenVoiceAlertKeysRef.current.add(next.dedupeKey);
    activeSpokenAlertRef.current = { ...next, started: false };
    rememberSpokenAlert(next, 'SPEAKING');
    setVoiceAlertNotice('');
    speakText(next.text, null, {
      force: true,
      onComplete: () => {
        if (activeSpokenAlertRef.current?.id !== next.id) return;
        activeSpokenAlertRef.current = null;
        rememberSpokenAlert(next, 'SPOKEN');
      },
      onError: (reason) => {
        if (activeSpokenAlertRef.current?.id !== next.id) return;
        activeSpokenAlertRef.current = null;
        const wasInterrupted = ['canceled', 'cancelled', 'interrupted'].includes(String(reason).toLowerCase());
        rememberSpokenAlert(next, wasInterrupted ? 'CANCELLED' : 'FAILED');
        if (!wasInterrupted) {
          setVoiceAlertNotice('Speech playback failed. The visual event and watch alert remain available below.');
        }
      },
    });
  }, [
    voiceAlertQueue,
    voiceAlertsEnabled,
    voiceAlertsMuted,
    monitorState,
    assistantStatus,
    isSpeakingAudio,
    isAskingScene,
    speechSynthesisSupported,
    speakText,
    rememberSpokenAlert,
  ]);

  useEffect(() => {
    const active = activeSpokenAlertRef.current;
    if (!active) return;
    if (assistantStatus === 'SPEAKING' && isSpeakingAudio) {
      active.started = true;
      return;
    }
    if (active.started && assistantStatus !== 'SPEAKING' && !isSpeakingAudio) {
      activeSpokenAlertRef.current = null;
      rememberSpokenAlert(active, 'CANCELLED');
    }
  }, [assistantStatus, isSpeakingAudio, rememberSpokenAlert]);

  const handleVoiceAlertsToggle = useCallback(() => {
    const nextEnabled = !voiceAlertsEnabled;
    setVoiceAlertsEnabled(nextEnabled);
    if (!nextEnabled) {
      clearQueuedVoiceAlerts('CANCELLED');
      cancelActiveVoiceAlert();
    }
  }, [voiceAlertsEnabled, clearQueuedVoiceAlerts, cancelActiveVoiceAlert]);

  const handleVoiceAlertsMuteToggle = useCallback(() => {
    const nextMuted = !voiceAlertsMuted;
    setVoiceAlertsMuted(nextMuted);
    if (nextMuted) {
      clearQueuedVoiceAlerts('CANCELLED');
      cancelActiveVoiceAlert();
    }
  }, [voiceAlertsMuted, clearQueuedVoiceAlerts, cancelActiveVoiceAlert]);

  const askSceneQuestion = useCallback(async (question, { speakAnswer = false } = {}) => {
    const trimmed = String(question || '').trim().slice(0, 500);
    if (!trimmed) return { ok: false, message: 'Enter a question about the camera scene.' };
    if (questionInFlightRef.current || isAskingScene) {
      return { ok: false, message: 'A scene question is already being answered.' };
    }

    const completedRecent = observations
      .filter((o) => o.status === 'COMPLETED')
      .slice(0, 5)
      .reverse()
      .map((o) => ({
        timestamp: o.timestamp,
        description: o.description || o.summary,
        objects: o.objects || [],
        persistentObjects: o.persistentObjects || [],
        newlyObservedObjects: o.newlyObservedObjects || [],
        disappearedObjects: o.disappearedObjects || [],
        sceneChanges: o.sceneChanges || '',
        visibleText: o.visibleText || '',
        limitations: o.limitations || [],
      }));

    if (completedRecent.length === 0) {
      const missingAnswer =
        'No analyzed observations are available for this monitoring session yet. Start monitoring manually to create observations, then ask again. I did not capture a frame for this question.';
      setSceneAnswers((prev) => [
        {
          id: `qa_empty_${Date.now()}`,
          question: trimmed,
          answer: missingAnswer,
          hasRecentObservation: false,
          isStale: true,
          confidence: 'LOW',
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 9),
      ]);
      setSceneQuestion('');
      if (speakAnswer) {
        try { speakText(missingAnswer, null, { force: true }); } catch { /* Speech service reports playback errors in voice state. */ }
      }
      return { ok: false, message: missingAnswer };
    }

    questionInFlightRef.current = true;
    const controller = new AbortController();
    questionAbortRef.current = controller;

    setIsAskingScene(true);
    try {
      const res = await askCameraSceneQuestionApi({
        question: trimmed,
        recentObservations: completedRecent,
        staleThresholdMs,
        signal: controller.signal,
      });
      if (!mountedRef.current) return { ok: false, message: 'Scene question cancelled.' };
      const answer = res.isStale && !/stale|may no longer reflect|may not reflect current/i.test(res.answer || '')
        ? `This answer is based on a stale observation and may no longer reflect the current scene. ${res.answer}`
        : res.answer;
      setSceneAnswers((prev) => [
        {
          id: `qa_${Date.now()}`,
          question: trimmed,
          answer,
          hasRecentObservation: res.hasRecentObservation,
          isStale: res.isStale,
          confidence: res.confidence,
          timestamp: new Date().toISOString(),
        },
        ...prev.slice(0, 9),
      ]);
      setSceneQuestion('');
      if (speakAnswer) {
        try { speakText(answer, null, { force: true }); } catch { /* Speech service reports playback errors in voice state. */ }
      }
      return { ok: true, message: answer };
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED' && mountedRef.current) {
        const message =
          err?.response?.data?.message ||
          err?.message ||
          'Unable to answer the scene question right now. Please try again.';
        setSceneAnswers((prev) => [
          {
            id: `qa_err_${Date.now()}`,
            question: trimmed,
            answer: message,
            hasRecentObservation: true,
            isStale: false,
            isError: true,
            timestamp: new Date().toISOString(),
          },
          ...prev.slice(0, 9),
        ]);
        if (speakAnswer) {
          try { speakText(message, null, { force: true }); } catch { /* Speech service reports playback errors in voice state. */ }
        }
        return { ok: false, message };
      }
      return { ok: false, message: 'Scene question cancelled.' };
    } finally {
      questionInFlightRef.current = false;
      if (mountedRef.current) setIsAskingScene(false);
    }
  }, [observations, isAskingScene, staleThresholdMs, speakText]);

  const handleAskSceneQuestion = (event) => {
    event.preventDefault();
    void askSceneQuestion(sceneQuestion.trim());
  };

  const voiceCommandControls = (
    <div className="rounded-2xl border border-sky-400/25 bg-slate-950/70 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-sky-200">Voice Camera Commands</div>
          <p className="mt-0.5 text-[10px] text-slate-400">Microphone starts only after you click Listen. Ask about visible objects, recent changes, or the current scene; answers use existing observations.</p>
        </div>
        <button
          type="button"
          disabled={!speechRecognitionSupported}
          onClick={() => assistantStatus === ASSISTANT_STATES.LISTENING ? stopListening() : startListening('CAMERA')}
          aria-label={assistantStatus === ASSISTANT_STATES.LISTENING ? 'Stop camera command listening' : 'Listen for camera commands'}
          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-xs text-sky-100 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {assistantStatus === ASSISTANT_STATES.LISTENING ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          {assistantStatus === ASSISTANT_STATES.LISTENING ? 'Stop Listening' : 'Listen for Commands'}
        </button>
      </div>

      {!speechRecognitionSupported && (
        <p role="status" className="text-xs text-amber-200">Speech recognition is not supported here. Use the camera controls below or try a supported browser.</p>
      )}
      {voiceError && (
        <p role="alert" className="text-xs text-rose-200">
          {voiceError}{voicePermissionDenied ? ' Microphone access was not granted; no camera action was taken.' : ''}
        </p>
      )}
      {voiceVisionNotice && (
        <div role="status" className="flex items-start justify-between gap-2 rounded-lg border border-cyan-400/20 bg-cyan-500/5 px-3 py-2 text-xs text-cyan-100">
          <span>{voiceVisionNotice}</span>
          <button type="button" onClick={clearVoiceVisionNotice} aria-label="Dismiss camera voice status"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {pendingVoiceVisionCommand && (
        <div role="alertdialog" aria-label="Camera monitoring confirmation" aria-modal="false" className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3">
          <p className="text-xs font-semibold text-amber-100">
            {pendingVoiceVisionCommand.action === 'ASK_SCENE'
              ? 'To answer this scene question, Jarvis needs to start camera monitoring.'
              : 'Your voice command requested camera monitoring.'}
          </p>
          <p className="mt-1 text-[11px] text-amber-100/80">
            Camera access will be requested only after you confirm. No frames are recorded or stored for this voice command.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!supported}
              onClick={() => void confirmPendingVoiceVisionCommand()}
              className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Confirm &amp; Start Monitoring
            </button>
            <button
              type="button"
              onClick={cancelPendingVoiceVisionCommand}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const handleVoiceCameraCommand = useCallback(async (command) => {
    if (command.action === 'STOP_MONITORING') {
      if (['MONITORING', 'PAUSED', 'REQUESTING'].includes(monitorState)) {
        stopMonitoring();
        return { message: 'Camera monitoring stopped.' };
      }
      return { message: 'Camera monitoring is already stopped.' };
    }
    if (command.action === 'PAUSE_MONITORING') {
      if (monitorState === 'MONITORING') {
        pauseMonitoring();
        return { message: 'Camera monitoring paused.' };
      }
      return { message: monitorState === 'PAUSED' ? 'Camera monitoring is already paused.' : 'Camera monitoring is not active.' };
    }
    if (command.action === 'RESUME_MONITORING') {
      if (monitorState === 'PAUSED') {
        resumeMonitoring();
        return { message: 'Camera monitoring resumed.' };
      }
      return { message: monitorState === 'MONITORING' ? 'Camera monitoring is already running.' : 'Camera monitoring is not paused.' };
    }
    if (command.action === 'ASK_SCENE') {
      return askSceneQuestion(command.question || 'What is happening around me?', { speakAnswer: true });
    }
    return { message: 'That camera voice command is not supported.' };
  }, [monitorState, stopMonitoring, pauseMonitoring, resumeMonitoring, askSceneQuestion]);

  const confirmCameraVoiceStart = useCallback(() => startMonitoring(), [startMonitoring]);

  useEffect(() => {
    const completedRecent = observations
      .filter((o) => o.status === 'COMPLETED')
      .slice(0, 5)
      .reverse()
      .map((o) => ({
        timestamp: o.timestamp,
        description: o.description || o.summary,
        objects: o.objects || [],
        persistentObjects: o.persistentObjects || [],
        newlyObservedObjects: o.newlyObservedObjects || [],
        disappearedObjects: o.disappearedObjects || [],
        sceneChanges: o.sceneChanges || '',
        visibleText: o.visibleText || '',
        limitations: o.limitations || [],
      }));

    updateCameraSessionSnapshot({
      monitorState,
      observations: completedRecent,
      lastAnalysisAt: latestObservation?.timestamp || null,
      preserveObservations: completedRecent.length === 0,
    });
  }, [observations, monitorState, latestObservation?.timestamp, updateCameraSessionSnapshot]);

  const handleClearSessionHistory = useCallback(() => {
    clearSessionHistory();
    updateCameraSessionSnapshot({
      monitorState: 'IDLE',
      observations: [],
      lastAnalysisAt: null,
      preserveObservations: false,
    });
  }, [clearSessionHistory, updateCameraSessionSnapshot]);

  useEffect(() => registerCameraVoiceController({
    handleCommand: handleVoiceCameraCommand,
    confirmStart: confirmCameraVoiceStart,
  }), [registerCameraVoiceController, handleVoiceCameraCommand, confirmCameraVoiceStart]);

  if (!supported) {
    return (
      <div className="space-y-3">
        {voiceCommandControls}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/8 px-5 py-8 text-center">
          <VideoOff className="h-8 w-8 text-amber-300" />
          <p className="mt-2 text-sm font-medium text-amber-100">Camera API Unavailable</p>
          <p className="mt-1 max-w-md text-xs text-amber-200/80">
            This browser or context does not support <code>navigator.mediaDevices.getUserMedia</code>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {voiceCommandControls}
      {/* Header Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-cyan-300 uppercase">
            <Activity className="h-4 w-4" />
            <span>Controlled Scene Monitoring</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Bounded interval sampling ({MIN_SAMPLING_INTERVAL_MS / 1000}s+ min). No background storage or autonomous actions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isProcessingFrame && (
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/45 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[10px] text-cyan-200">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>PROCESSING FRAME</span>
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
              monitorState === 'MONITORING'
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                : monitorState === 'PAUSED'
                  ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                  : monitorState === 'LIMIT_REACHED'
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-100'
                    : 'border-white/15 bg-slate-900 text-slate-300'
            }`}
          >
            {monitorState === 'MONITORING' && (
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
            )}
            <span>{monitorState === 'MONITORING' ? 'MONITORING ACTIVE' : monitorState}</span>
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-100">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
            <span>{error}</span>
          </span>
          <button type="button" onClick={clearError} aria-label="Dismiss monitor error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {limitNotice && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>{limitNotice}</span>
        </div>
      )}

      {/* Monitoring Controls + Sampling Config */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(monitorState === 'IDLE' ||
            monitorState === 'STOPPED' ||
            monitorState === 'LIMIT_REACHED') && (
            <button
              type="button"
              onClick={startMonitoring}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 shadow-[0_0_16px_rgba(0,229,255,0.16)] transition hover:bg-cyan-500/30"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Start Monitoring</span>
            </button>
          )}

          {monitorState === 'REQUESTING' && (
            <button
              type="button"
              onClick={stopMonitoring}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/45 bg-rose-500/18 px-3.5 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/28"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Cancel Camera Request</span>
            </button>
          )}

          {monitorState === 'MONITORING' && (
            <button
              type="button"
              onClick={pauseMonitoring}
              className="inline-flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/18 px-3.5 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/28"
            >
              <Pause className="h-3.5 w-3.5" />
              <span>Pause Monitoring</span>
            </button>
          )}

          {monitorState === 'PAUSED' && (
            <button
              type="button"
              onClick={resumeMonitoring}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Resume Monitoring</span>
            </button>
          )}

          {(monitorState === 'MONITORING' || monitorState === 'PAUSED') && (
            <button
              type="button"
              onClick={stopMonitoring}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/45 bg-rose-500/18 px-3.5 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/28"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop Monitoring</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
            <span>Interval:</span>
            <select
              aria-label="Sampling interval"
              value={samplingIntervalMs}
              onChange={(e) => setSamplingIntervalMs(Number(e.target.value))}
              className="rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1 text-xs text-cyan-200 focus:border-cyan-400 focus:outline-none"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <span className="font-mono text-[11px] text-slate-400">
            Obs: {completedCount}/{effectiveMaxObs}
            {skippedFrames > 0 ? ` · Skipped: ${skippedFrames}` : ''}
          </span>
        </div>
      </div>

      {/* Live Camera Preview during Monitoring/Paused */}
      <div
        className={
          monitorState === 'MONITORING' || monitorState === 'PAUSED' ? 'block' : 'hidden'
        }
      >
        <div className="overflow-hidden rounded-2xl border border-rose-400/35 bg-black/80 p-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-2 font-mono text-[10px] text-rose-200">
            <span className="flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  monitorState === 'MONITORING' ? 'animate-pulse bg-rose-400' : 'bg-amber-400'
                }`}
              />
              {monitorState === 'PAUSED'
                ? 'MONITORING PAUSED (NO FRAMES SAMPLED)'
                : 'LOCAL CAMERA FEED · SAMPLED FRAMES ONLY'}
            </span>
            <span>{deviceInfo}</span>
          </div>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-label="Live monitoring camera preview"
            className="mx-auto max-h-64 w-full rounded-xl object-contain"
          />
        </div>
      </div>

      {/* Latest Scene Intelligence Card */}
      {latestObservation && (
        <div className="rounded-2xl border border-cyan-400/25 bg-slate-950/75 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
              <Eye className="h-4 w-4" />
              <span>Live Scene Intelligence</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                Last Analysis: {formatMessageTime(latestObservation.timestamp)}
              </span>
              {isLatestStale && (
                <span className="rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
                  STALE ({Math.round((latestAgeMs || 0) / 1000)}s ago)
                </span>
              )}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-100 sm:text-sm">
            {latestObservation.description || latestObservation.summary}
          </p>

          {!latestObservation.hasPreviousBaseline && (
            <div className="font-mono text-[10px] text-cyan-300/80">
              Baseline observation established — future ticks will report newly appeared/removed objects.
            </div>
          )}

          {/* New vs Persistent vs Removed Objects */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {latestObservation.newlyObservedObjects?.length > 0 && (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/8 p-2.5 space-y-1">
                <div className="font-mono text-[10px] text-emerald-300 uppercase">
                  New Observations ({latestObservation.newlyObservedObjects.length})
                </div>
                <div className="flex flex-wrap gap-1">
                  {latestObservation.newlyObservedObjects.map((o, i) => (
                    <span
                      key={i}
                      className="rounded border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-100"
                    >
                      + {o}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {latestObservation.persistentObjects?.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-900/70 p-2.5 space-y-1">
                <div className="font-mono text-[10px] text-slate-400 uppercase">
                  {latestObservation.hasPreviousBaseline
                    ? `Persistent Objects (${latestObservation.persistentObjects.length})`
                    : `Observed Objects (${latestObservation.persistentObjects.length})`}
                </div>
                <div className="flex flex-wrap gap-1">
                  {latestObservation.persistentObjects.map((o, i) => (
                    <span
                      key={i}
                      className="rounded border border-white/12 bg-slate-950/75 px-2 py-0.5 text-[11px] text-slate-200"
                    >
                      {o}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {latestObservation.disappearedObjects?.length > 0 && (
            <div className="text-[11px] text-slate-400">
              No longer visible: {latestObservation.disappearedObjects.join(', ')}
            </div>
          )}

          {latestObservation.sceneChanges && latestObservation.hasPreviousBaseline && (
            <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/8 px-3 py-2 text-xs text-cyan-100">
              <strong>Scene Changes:</strong> {latestObservation.sceneChanges}
            </div>
          )}

          {latestObservation.visibleText && (
            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-2.5">
              <div className="font-mono text-[10px] text-cyan-300 uppercase">Readable Text</div>
              <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-200">
                {latestObservation.visibleText}
              </pre>
            </div>
          )}

          {latestObservation.limitations?.length > 0 && (
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 p-2.5 text-xs text-amber-100">
              <span className="font-mono text-[10px] text-amber-300 uppercase">
                Uncertainties:{' '}
              </span>
              {latestObservation.limitations.join(' · ')}
            </div>
          )}
        </div>
      )}

      {/* Temporal Scene Understanding & Synthesis (7D-C) */}
      <div className="rounded-2xl border border-cyan-400/20 bg-slate-950/65 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Temporal Scene Understanding</span>
          </div>
          <button
            type="button"
            disabled={completedCount === 0 || isSynthesizingTemporal}
            onClick={() => synthesizeTemporalBrief(staleThresholdMs)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/45 bg-cyan-500/18 px-3 py-1.5 font-mono text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-500/28 disabled:opacity-45"
          >
            {isSynthesizingTemporal ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            <span>
              {isSynthesizingTemporal ? 'Synthesizing...' : 'Synthesize Temporal Brief (AI)'}
            </span>
          </button>
        </div>

        {!temporalSummary ? (
          <p className="text-xs text-slate-500">
            Temporal scene summary builds automatically as sampled frames are observed across time.
          </p>
        ) : (
          <div className="space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
              <span>Observations: {temporalSummary.observationCount}</span>
              {temporalSummary.isStale && (
                <span className="rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
                  STALE TEMPORAL SUMMARY
                </span>
              )}
              {temporalSummary.model && <span>Source: {temporalSummary.model}</span>}
            </div>

            <p className="leading-relaxed text-slate-100">{temporalSummary.summary}</p>

            {temporalSummary.directObservations?.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-900/70 p-2.5 space-y-1">
                <div className="font-mono text-[10px] text-cyan-300 uppercase">
                  Direct Observations
                </div>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-slate-200">
                  {temporalSummary.directObservations.slice(-4).map((obsLine, i) => (
                    <li key={i}>{obsLine}</li>
                  ))}
                </ul>
              </div>
            )}

            {temporalSummary.inferredExplanations?.length > 0 && (
              <div className="rounded-xl border border-blue-400/25 bg-blue-500/8 p-2.5 space-y-1">
                <div className="font-mono text-[10px] text-blue-300 uppercase">
                  Cautious Explanations (Inference)
                </div>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-blue-100">
                  {temporalSummary.inferredExplanations.map((infLine, i) => (
                    <li key={i}>{infLine}</li>
                  ))}
                </ul>
              </div>
            )}

            {temporalSummary.uncertainties?.length > 0 && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 p-2.5 text-[11px] text-amber-100">
                <strong className="font-mono text-[10px] text-amber-300 uppercase">
                  Uncertainties:{' '}
                </strong>
                {temporalSummary.uncertainties.join(' · ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Session Analytics Dashboard (7D-D), reusing 7D-C watch management */}
      <CameraSessionDashboard
        monitorState={monitorState}
        observations={observations}
        visualEvents={visualEventHistory}
        watchConditions={watchConditions}
        watchAlerts={watchAlerts}
        suppressedAlertCount={suppressedAlertCount}
        voiceAlertsEnabled={voiceAlertsEnabled}
        voiceAlertsMuted={voiceAlertsMuted}
        speechSynthesisSupported={speechSynthesisSupported}
        voiceAlertQueueCount={voiceAlertQueue.length}
        voiceAlertNotice={voiceAlertNotice}
        spokenVoiceAlerts={spokenVoiceAlerts}
        temporalSummary={temporalSummary}
        sessionStartedAt={sessionStartedAt}
        sessionEndedAt={sessionEndedAt}
        nowMs={nowMs}
        onAddCondition={addWatchCondition}
        onUpdateCondition={updateWatchCondition}
        onToggleCondition={toggleWatchCondition}
        onRemoveCondition={removeWatchCondition}
        onDismissAlert={dismissWatchAlert}
        onClearAlerts={clearWatchAlerts}
        onToggleVoiceAlerts={handleVoiceAlertsToggle}
        onToggleVoiceAlertsMute={handleVoiceAlertsMuteToggle}
      />

      {/* Camera Scene Questions */}
      <div className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
        <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Camera Scene Questions</span>
        </div>

        <form onSubmit={handleAskSceneQuestion} className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {SCENE_QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setSceneQuestion(q)}
                className="rounded-lg border border-white/10 bg-slate-900/75 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-cyan-400/35 hover:text-cyan-200"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={sceneQuestion}
              onChange={(e) => setSceneQuestion(e.target.value)}
              placeholder="Ask about visible objects, setup, readable text, or changes..."
              aria-label="Ask camera scene question"
              className="min-w-0 flex-1 rounded-xl border border-cyan-400/20 bg-slate-950 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!sceneQuestion.trim() || isAskingScene}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/30 disabled:opacity-45"
            >
              {isAskingScene ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Ask Scene</span>
            </button>
          </div>
        </form>

        {sceneAnswers.length > 0 && (
          <div className="jarvis-scroll max-h-60 space-y-2 overflow-y-auto pr-1">
            {sceneAnswers.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                  item.isError
                    ? 'border-rose-400/35 bg-rose-500/10 text-rose-100'
                    : item.isStale || !item.hasRecentObservation
                      ? 'border-amber-400/35 bg-amber-500/10 text-amber-100'
                      : 'border-cyan-400/20 bg-slate-900/75 text-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="text-cyan-300">Q: {item.question}</span>
                  <div className="flex items-center gap-1.5">
                    {!item.hasRecentObservation ? (
                      <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-amber-100">
                        NO RECENT FRAME
                      </span>
                    ) : item.isStale ? (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                        STALE CONTEXT
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Sparkles className="h-2.5 w-2.5" />
                        RECENT
                      </span>
                    )}
                  </div>
                </div>
                <div className="jarvis-markdown leading-relaxed">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    urlTransform={sanitizeMarkdownUrl}
                  >
                    {normalizeMarkdownContent(item.answer)}
                  </ReactMarkdown>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bounded Session History (no raw frames saved) */}
      <div className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
            <History className="h-3.5 w-3.5" />
            <span>
              Session Observations ({observations.length}/{effectiveMaxObs})
            </span>
          </div>
          {observations.length > 0 && (
            <button
              type="button"
              onClick={handleClearSessionHistory}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 font-mono text-[10px] text-slate-300 hover:border-rose-400/40 hover:text-rose-200"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear Session</span>
            </button>
          )}
        </div>

        {observations.length === 0 ? (
          <p className="text-xs text-slate-500">
            No monitoring observations yet. Click Start Monitoring to begin controlled interval sampling.
          </p>
        ) : (
          <div className="jarvis-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
            {observations.map((obs) => (
              <div
                key={obs.id}
                className="rounded-xl border border-white/10 bg-slate-900/70 p-2.5 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="text-slate-400">{formatMessageTime(obs.timestamp)}</span>
                  <span
                    className={`rounded border px-1.5 py-0.5 ${
                      obs.status === 'COMPLETED'
                        ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {obs.status}
                  </span>
                </div>
                <p className="text-slate-200">{obs.description || obs.summary}</p>
                {obs.objects?.length > 0 && (
                  <div className="font-mono text-[10px] text-slate-400">
                    Objects: {obs.objects.join(', ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
