import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AssistantContext } from '../hooks/useAssistant';
import { ASSISTANT_STATES, DEFAULT_SETTINGS } from '../services/assistantConfig';
import {
  clearConversationContextById,
  deleteConversationById,
  fetchConversationById,
  fetchConversations,
  renameConversationById,
  streamChatMessage,
} from '../services/assistantService';
import { deleteTask } from '../services/taskService';
import { clearAllMemoriesApi, createMemory } from '../services/memoryService';
import {
  deleteNotificationApi,
  fetchNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  subscribeToNotificationStream,
} from '../services/proactiveService';
import {
  cleanTextForSpeech,
  getAvailableBrowserVoices,
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  logVoiceDebug,
  mapRecognitionError,
  parseCameraVoiceCommand,
  parseCameraSceneFollowUp,
  primeSpeechSynthesis,
  resolveVoiceSelection,
  selectPreferredVoice,
  splitTextForSpeech,
} from '../services/voiceService';

const SETTINGS_STORAGE_KEY = 'jarvis_phase1_settings';

const INITIAL_CAMERA_SNAPSHOT = {
  monitorState: 'IDLE',
  observations: [],
  lastAnalysisAt: null,
  updatedAt: 0,
};

export const CAMERA_CONTEXT_STALE_MS = 300000;
export const CAMERA_CONTEXT_EXPIRED_MS = 900000;

function computeCameraFreshnessSnapshot(snapshot = INITIAL_CAMERA_SNAPSHOT) {
  const obsList = Array.isArray(snapshot?.observations) ? snapshot.observations : [];
  if (obsList.length === 0) {
    return { status: 'NO_RECENT_FRAME', isStale: true, isExpired: false, ageMs: null, observationCount: 0 };
  }
  const latest = obsList[obsList.length - 1];
  const ts = latest?.timestamp
    ? Date.parse(latest.timestamp)
    : snapshot?.lastAnalysisAt
      ? Date.parse(snapshot.lastAnalysisAt)
      : NaN;
  const ageMs = Number.isFinite(ts) ? Math.max(0, Date.now() - ts) : null;
  const isExpired = ageMs !== null && ageMs > CAMERA_CONTEXT_EXPIRED_MS;
  const isStale = ageMs === null || ageMs > CAMERA_CONTEXT_STALE_MS;
  return {
    status: isExpired ? 'EXPIRED' : isStale ? 'STALE' : 'RECENT',
    isStale,
    isExpired,
    ageMs,
    observationCount: obsList.length,
    lastObservationAt: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
  };
}

function loadSettingsFromStorage() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    const merged = {
      ...DEFAULT_SETTINGS,
      ...(stored && typeof stored === 'object' ? stored : {}),
    };
    if (!merged.assistantName || !String(merged.assistantName).trim()) {
      merged.assistantName = DEFAULT_SETTINGS.assistantName;
    }
    if (!merged.operatorName || !String(merged.operatorName).trim()) {
      merged.operatorName = DEFAULT_SETTINGS.operatorName;
    }
    if (!merged.recognitionLang || !String(merged.recognitionLang).trim()) {
      merged.recognitionLang = DEFAULT_SETTINGS.recognitionLang;
    }
    const parsedRate = Number(merged.voiceRate);
    merged.voiceRate =
      Number.isFinite(parsedRate) && parsedRate >= 0.75 && parsedRate <= 1.5
        ? parsedRate
        : DEFAULT_SETTINGS.voiceRate;
    const parsedPitch = Number(merged.voicePitch);
    merged.voicePitch =
      Number.isFinite(parsedPitch) && parsedPitch >= 0.7 && parsedPitch <= 1.3
        ? parsedPitch
        : DEFAULT_SETTINGS.voicePitch;
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function toConversationSummary(detail) {
  const lastMsg =
    detail.messages && detail.messages.length > 0
      ? detail.messages[detail.messages.length - 1]
      : null;

  return {
    id: detail.id,
    title: detail.title,
    messageCount: detail.messageCount ?? detail.messages?.length ?? 0,
    lastMessagePreview: lastMsg ? lastMsg.content.slice(0, 140) : '',
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

export function AssistantProvider({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [settings, setSettings] = useState(loadSettingsFromStorage);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [activeMessages, setActiveMessages] = useState([]);
  const [activeToolCalls, setActiveToolCalls] = useState([]);
  const [resolvedActions, setResolvedActions] = useState({});
  const [pendingMemorySuggestions, setPendingMemorySuggestions] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [status, setStatus] = useState(ASSISTANT_STATES.ONLINE);
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [isLoadingConversation, setIsLoadingConversation] = useState(false);
  const [chatError, setChatError] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Voice Assistant States
  const [chatInput, setChatInput] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [voicePermissionDenied, setVoicePermissionDenied] = useState(false);
  const [pendingVoiceVisionCommand, setPendingVoiceVisionCommand] = useState(null);
  const [voiceVisionNotice, setVoiceVisionNotice] = useState('');
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  const [availableVoices, setAvailableVoices] = useState(() => getAvailableBrowserVoices());
  const [cameraSessionSnapshot, setCameraSessionSnapshot] = useState(INITIAL_CAMERA_SNAPSHOT);
  const [retainedConversationContext, setRetainedConversationContext] = useState(null);
  const [chatMultimodalDraft, setChatMultimodalDraft] = useState({
    image: null,
    document: null,
    visionRecord: null,
    includeCameraContext: false,
  });

  const speechRecognitionSupported = useMemo(() => isSpeechRecognitionSupported(), []);
  const speechSynthesisSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  const abortControllerRef = useRef(null);
  const requestGenerationRef = useRef(0);
  const conversationLoadGenRef = useRef(0);
  const isSendingRequestRef = useRef(false);
  const lastSubmitFingerprintRef = useRef({ key: '', at: 0 });
  const pendingClearScopesRef = useRef(new Set());
  const retainedContextRef = useRef(retainedConversationContext);
  const speakingTimerRef = useRef(null);
  const recognitionRef = useRef(null);
  const recognitionGenerationRef = useRef(0);
  const recognitionModeRef = useRef('CHAT');
  const cameraVoiceControllerRef = useRef(null);
  const lastCameraCommandRef = useRef({ key: '', at: 0 });
  const pendingVoiceCommandRef = useRef(null);
  const cancelledRecognitionRef = useRef(false);
  const finalTranscriptRef = useRef('');
  const activeUtteranceRef = useRef(null);
  const speakSequenceRef = useRef(0);
  const activeSpeakCallbacksRef = useRef(null);
  const speakDelayTimerRef = useRef(null);
  const speakWatchdogRef = useRef(null);
  const sendMessageRef = useRef(null);
  const speakTextRef = useRef(null);
  const statusRef = useRef(status);
  const settingsRef = useRef(settings);
  const cameraSnapshotRef = useRef(cameraSessionSnapshot);
  const chatDraftRef = useRef(chatMultimodalDraft);

  useEffect(() => {
    cameraSnapshotRef.current = cameraSessionSnapshot;
  }, [cameraSessionSnapshot]);

  useEffect(() => {
    chatDraftRef.current = chatMultimodalDraft;
  }, [chatMultimodalDraft]);

  useEffect(() => {
    retainedContextRef.current = retainedConversationContext;
  }, [retainedConversationContext]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues in restricted environments
    }
  }, [settings]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.themeAccent === 'cyan') {
      root.removeAttribute('data-accent');
    } else {
      root.setAttribute('data-accent', settings.themeAccent);
    }
  }, [settings.themeAccent]);

  // Subscribe to browser SpeechSynthesis voiceschanged
  useEffect(() => {
    if (!speechSynthesisSupported) return undefined;
    const synth = window.speechSynthesis;
    const handleVoicesChanged = () => {
      setAvailableVoices(getAvailableBrowserVoices());
    };
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', handleVoicesChanged);
      return () => synth.removeEventListener('voiceschanged', handleVoicesChanged);
    }
    return undefined;
  }, [speechSynthesisSupported]);

  const clearTimersAndRequests = useCallback(() => {
    requestGenerationRef.current += 1;
    isSendingRequestRef.current = false;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (speakingTimerRef.current) {
      clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
  }, []);

  const notifySupersededSpeech = useCallback((reason = 'interrupted') => {
    const pending = activeSpeakCallbacksRef.current;
    if (!pending) return;
    activeSpeakCallbacksRef.current = null;
    try {
      pending.onError?.(reason);
    } catch {
      /* Speech callbacks must not interrupt voice cleanup. */
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    notifySupersededSpeech('interrupted');
    speakSequenceRef.current += 1;
    activeUtteranceRef.current = null;
    if (speakDelayTimerRef.current) {
      clearTimeout(speakDelayTimerRef.current);
      speakDelayTimerRef.current = null;
    }
    if (speakWatchdogRef.current) {
      clearTimeout(speakWatchdogRef.current);
      speakWatchdogRef.current = null;
    }
    if (speakingTimerRef.current) {
      clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (speechSynthesisSupported) {
      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending || synth.paused) {
          synth.cancel();
          logVoiceDebug('Speech stopped/cancelled by user or lifecycle');
        }
      } catch {
        // Ignore synthesis cancel failures
      }
    }
    setIsSpeakingAudio(false);
    setStatus((prev) => (prev === ASSISTANT_STATES.SPEAKING ? ASSISTANT_STATES.ONLINE : prev));
  }, [notifySupersededSpeech, speechSynthesisSupported]);

  const stopListening = useCallback(() => {
    recognitionGenerationRef.current += 1;
    cancelledRecognitionRef.current = true;
    const activeRec = recognitionRef.current;
    recognitionRef.current = null;
    if (activeRec) {
      try {
        activeRec.abort();
      } catch {
        // Ignore abort errors on already-ended sessions
      }
    }
    setLiveTranscript('');
    setStatus((prev) => (prev === ASSISTANT_STATES.LISTENING ? ASSISTANT_STATES.ONLINE : prev));
  }, []);

  const speakText = useCallback(
    (rawText, overrideSettings = null, { force = false, onComplete, onError } = {}) => {
      const cfg = overrideSettings || settingsRef.current;
      const mySeqId = speakSequenceRef.current + 1;
      const reportSpeechError = (reason) => {
        if (activeSpeakCallbacksRef.current?.seqId === mySeqId) {
          activeSpeakCallbacksRef.current = null;
        }
        try { onError?.(reason); } catch { /* Speech callbacks must not interrupt voice cleanup. */ }
      };
      const reportSpeechComplete = () => {
        if (activeSpeakCallbacksRef.current?.seqId === mySeqId) {
          activeSpeakCallbacksRef.current = null;
        }
        try { onComplete?.(); } catch { /* Speech callbacks must not interrupt voice cleanup. */ }
      };

      logVoiceDebug('speakText invoked', {
        voiceResponsesEnabled: Boolean(cfg.voiceResponsesEnabled),
        force,
        speechSynthesisSupported,
      });

      if (!force && !cfg.voiceResponsesEnabled) {
        logVoiceDebug('Speech skipped: voiceResponsesEnabled is disabled');
        reportSpeechError('disabled');
        return;
      }

      if (!speechSynthesisSupported) {
        logVoiceDebug('Speech skipped: window.speechSynthesis is unavailable');
        setVoiceError('Text-to-Speech is not supported in this browser.');
        reportSpeechError('unsupported');
        return;
      }

      setVoiceError('');

      const spokenText = cleanTextForSpeech(rawText);
      if (!spokenText) {
        logVoiceDebug('Speech skipped: cleaned text is empty');
        reportSpeechError('empty');
        return;
      }

      const chunks = splitTextForSpeech(spokenText, 220);
      if (chunks.length === 0) {
        logVoiceDebug('Speech skipped: no speakable chunks produced');
        reportSpeechError('empty');
        return;
      }

      const synth = window.speechSynthesis;
      const voices = getAvailableBrowserVoices();
      const triedVoiceURIs = new Set();
      let chosenVoice = selectPreferredVoice(
        voices,
        cfg.speechVoiceURI,
        cfg.recognitionLang || 'en-IN'
      );

      const effectiveRate = Number(cfg.voiceRate) || DEFAULT_SETTINGS.voiceRate;
      const effectivePitch = Number(cfg.voicePitch) || DEFAULT_SETTINGS.voicePitch;

      logVoiceDebug('Speech configuration prepared', {
        availableVoicesCount: voices.length,
        selectedVoice: chosenVoice
          ? `${chosenVoice.name} (${chosenVoice.lang}, local=${chosenVoice.localService})`
          : 'OS / Browser Default',
        targetLang: chosenVoice?.lang || cfg.recognitionLang || 'en-IN',
        rate: effectiveRate,
        pitch: effectivePitch,
        chunkCount: chunks.length,
        textPreview: spokenText.slice(0, 80),
      });

      notifySupersededSpeech('interrupted');
      const seqId = mySeqId;
      speakSequenceRef.current = seqId;
      activeSpeakCallbacksRef.current = { seqId, onError };

      if (speakDelayTimerRef.current) {
        clearTimeout(speakDelayTimerRef.current);
        speakDelayTimerRef.current = null;
      }
      if (speakWatchdogRef.current) {
        clearTimeout(speakWatchdogRef.current);
        speakWatchdogRef.current = null;
      }

      const speakChunkAt = (chunkIdx, allowFallbackToDefault = true) => {
        if (speakSequenceRef.current !== seqId) {
          logVoiceDebug('Speech chunk aborted: superseded by newer sequence', { seqId, chunkIdx });
          return;
        }

        const chunkText = chunks[chunkIdx];
        const utterance = new window.SpeechSynthesisUtterance(chunkText);
        activeUtteranceRef.current = utterance;

        if (chosenVoice) {
          utterance.voice = chosenVoice;
          utterance.lang = chosenVoice.lang;
        } else {
          utterance.lang = cfg.recognitionLang || 'en-IN';
        }

        utterance.rate = effectiveRate;
        utterance.pitch = effectivePitch;

        let started = false;
        if (speakWatchdogRef.current) {
          clearTimeout(speakWatchdogRef.current);
        }
        speakWatchdogRef.current = setTimeout(() => {
          speakWatchdogRef.current = null;
          if (started || speakSequenceRef.current !== seqId || activeUtteranceRef.current !== utterance) {
            return;
          }
          logVoiceDebug('Speech watchdog triggered: utterance did not start in time', {
            chunkIdx,
            hadCustomVoice: Boolean(chosenVoice),
          });
          try {
            synth.cancel();
          } catch {
            // Ignore cancel errors
          }
          if (chosenVoice && allowFallbackToDefault) {
            if (chosenVoice.voiceURI) triedVoiceURIs.add(chosenVoice.voiceURI);
            const nextVoice = selectPreferredVoice(
              voices,
              '',
              cfg.recognitionLang || 'en-IN',
              { excludeURIs: Array.from(triedVoiceURIs) }
            );
            chosenVoice = nextVoice;
            speakDelayTimerRef.current = setTimeout(() => {
              speakDelayTimerRef.current = null;
              speakChunkAt(chunkIdx, Boolean(nextVoice));
            }, 80);
            return;
          }
          activeUtteranceRef.current = null;
          setIsSpeakingAudio(false);
          setStatus((prev) => (prev === ASSISTANT_STATES.SPEAKING ? ASSISTANT_STATES.ONLINE : prev));
          setVoiceError(
            'Browser speech engine did not start audio playback. Check your browser/OS audio output or try selecting a different voice in Settings.'
          );
          reportSpeechError('timeout');
        }, 1500);

        utterance.onstart = () => {
          if (speakSequenceRef.current !== seqId || activeUtteranceRef.current !== utterance) return;
          started = true;
          if (speakWatchdogRef.current) {
            clearTimeout(speakWatchdogRef.current);
            speakWatchdogRef.current = null;
          }
          logVoiceDebug('Utterance started', { chunkIdx, totalChunks: chunks.length });
          setIsSpeakingAudio(true);
          setStatus(ASSISTANT_STATES.SPEAKING);
        };

        utterance.onend = () => {
          if (speakSequenceRef.current !== seqId || activeUtteranceRef.current !== utterance) return;
          if (speakWatchdogRef.current) {
            clearTimeout(speakWatchdogRef.current);
            speakWatchdogRef.current = null;
          }
          logVoiceDebug('Utterance ended', { chunkIdx, totalChunks: chunks.length });
          if (chunkIdx + 1 < chunks.length) {
            speakChunkAt(chunkIdx + 1, allowFallbackToDefault);
            return;
          }
          activeUtteranceRef.current = null;
          setIsSpeakingAudio(false);
          setStatus((prev) => (prev === ASSISTANT_STATES.SPEAKING ? ASSISTANT_STATES.ONLINE : prev));
          reportSpeechComplete();
        };

        utterance.onerror = (event) => {
          if (speakSequenceRef.current !== seqId || activeUtteranceRef.current !== utterance) return;
          if (speakWatchdogRef.current) {
            clearTimeout(speakWatchdogRef.current);
            speakWatchdogRef.current = null;
          }
          const errCode = event?.error || 'unknown';
          logVoiceDebug('Utterance error', { chunkIdx, error: errCode });

          if (chosenVoice && allowFallbackToDefault && errCode !== 'not-allowed' && errCode !== 'canceled' && errCode !== 'interrupted') {
            if (chosenVoice.voiceURI) triedVoiceURIs.add(chosenVoice.voiceURI);
            const nextVoice = selectPreferredVoice(
              voices,
              '',
              cfg.recognitionLang || 'en-IN',
              { excludeURIs: Array.from(triedVoiceURIs) }
            );
            chosenVoice = nextVoice;
            try {
              synth.cancel();
            } catch {
              // Ignore
            }
            speakDelayTimerRef.current = setTimeout(() => {
              speakDelayTimerRef.current = null;
              speakChunkAt(chunkIdx, Boolean(nextVoice));
            }, 80);
            return;
          }

          reportSpeechError(errCode);

          activeUtteranceRef.current = null;
          setIsSpeakingAudio(false);
          setStatus((prev) => (prev === ASSISTANT_STATES.SPEAKING ? ASSISTANT_STATES.ONLINE : prev));

          if (errCode === 'not-allowed') {
            setVoiceError(
              'Browser blocked automatic speech playback. Click the speaker icon on the message or Test Voice Output in Settings.'
            );
          } else if (errCode !== 'interrupted' && errCode !== 'canceled') {
            setVoiceError(`Unable to play spoken audio in this browser (${errCode}).`);
          }
        };

        try {
          if (synth.paused) {
            synth.resume();
          }
          synth.speak(utterance);
        } catch (err) {
          if (speakWatchdogRef.current) {
            clearTimeout(speakWatchdogRef.current);
            speakWatchdogRef.current = null;
          }
          logVoiceDebug('speechSynthesis.speak threw', { message: err?.message });
          activeUtteranceRef.current = null;
          setIsSpeakingAudio(false);
          setStatus((prev) => (prev === ASSISTANT_STATES.SPEAKING ? ASSISTANT_STATES.ONLINE : prev));
          setVoiceError('Browser speech synthesis threw an error while starting playback.');
          reportSpeechError('speak-failed');
        }
      };

      const needsCancel = Boolean(synth.speaking || synth.pending);
      if (needsCancel) {
        try {
          synth.cancel();
        } catch {
          // Ignore cancel errors
        }
        // Brief delay avoids Chromium swallowing .speak() immediately after .cancel()
        speakDelayTimerRef.current = setTimeout(() => {
          speakDelayTimerRef.current = null;
          speakChunkAt(0);
        }, 60);
      } else {
        speakChunkAt(0);
      }
    },
    [notifySupersededSpeech, speechSynthesisSupported]
  );

  useEffect(() => {
    speakTextRef.current = speakText;
  }, [speakText]);

  // Stop voice recognition and audio playback on route navigation
  useEffect(() => {
    stopListening();
    stopSpeaking();
  }, [location.pathname, stopListening, stopSpeaking]);

  // Stop voice recognition and audio playback when browser tab becomes inactive
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopListening();
        stopSpeaking();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [stopListening, stopSpeaking]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearTimersAndRequests();
      stopListening();
      stopSpeaking();
    };
  }, [clearTimersAndRequests, stopListening, stopSpeaking]);

  const refreshConversations = useCallback(async () => {
    try {
      const list = await fetchConversations();
      setConversations(list);
    } catch {
      // Handled by auth/UI when needed
    } finally {
      setIsLoadingConversations(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadInitialConversations() {
      try {
        const list = await fetchConversations();
        if (active) {
          setConversations(list);
        }
      } catch {
        if (active) {
          setConversations([]);
        }
      } finally {
        if (active) {
          setIsLoadingConversations(false);
        }
      }
    }
    loadInitialConversations();
    return () => {
      active = false;
    };
  }, []);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const stopResponse = useCallback(() => {
    clearTimersAndRequests();
    stopListening();
    stopSpeaking();
    setStatus(ASSISTANT_STATES.ONLINE);
    setActiveToolCalls([]);
    setActiveMessages((prev) => prev.filter((msg) => !msg.isStreaming));
  }, [clearTimersAndRequests, stopListening, stopSpeaking]);

  const updateCameraSessionSnapshot = useCallback((snapshot) => {
    if (!snapshot || typeof snapshot !== 'object') return;
    setCameraSessionSnapshot((prev) => {
      const incomingObs = Array.isArray(snapshot.observations)
        ? snapshot.observations.slice(-5)
        : [];
      const keepPrev = Boolean(snapshot.preserveObservations) && prev.observations.length > 0 && incomingObs.length === 0;
      return {
        monitorState: String(snapshot.monitorState || prev.monitorState || 'IDLE'),
        observations: keepPrev ? prev.observations : incomingObs,
        lastAnalysisAt: keepPrev ? prev.lastAnalysisAt : (snapshot.lastAnalysisAt || null),
        updatedAt: Date.now(),
      };
    });
  }, []);

  const attachChatImage = useCallback((file, kind = 'IMAGE') => {
    if (!file) return;
    setChatMultimodalDraft((prev) => {
      if (prev.image?.previewUrl) {
        try {
          URL.revokeObjectURL(prev.image.previewUrl);
        } catch {
          // Ignore URL cleanup errors
        }
      }
      const previewUrl =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : '';
      return {
        ...prev,
        image: {
          file,
          previewUrl,
          kind,
          label: file.name || 'image',
          mimeType: file.type || '',
          fileSizeBytes: file.size || 0,
        },
      };
    });
  }, []);

  const removeChatImage = useCallback(() => {
    setChatMultimodalDraft((prev) => {
      if (prev.image?.previewUrl) {
        try {
          URL.revokeObjectURL(prev.image.previewUrl);
        } catch {
          // Ignore URL cleanup errors
        }
      }
      return { ...prev, image: null };
    });
  }, []);

  const attachChatDocument = useCallback((doc) => {
    if (!doc?.id && !doc?._id) return;
    setChatMultimodalDraft((prev) => ({
      ...prev,
      document: {
        id: doc.id || doc._id,
        label: doc.fileName || doc.label || 'Document',
        fileType: doc.fileType || 'DOCUMENT',
        pageCount: doc.pageCount || 1,
        shortSummary: doc.summary?.shortSummary || '',
      },
    }));
  }, []);

  const removeChatDocument = useCallback(() => {
    setChatMultimodalDraft((prev) => ({ ...prev, document: null }));
  }, []);

  const attachChatVisionRecord = useCallback((record) => {
    if (!record?.id && !record?._id) return;
    setChatMultimodalDraft((prev) => ({
      ...prev,
      visionRecord: {
        id: record.id || record._id,
        label: record.fileName || record.label || 'Vision analysis',
        sourceType: record.sourceType || 'IMAGE_UPLOAD',
        summary: record.summary || record.analysis?.summary || '',
      },
    }));
  }, []);

  const removeChatVisionRecord = useCallback(() => {
    setChatMultimodalDraft((prev) => ({ ...prev, visionRecord: null }));
  }, []);

  const toggleChatCameraContext = useCallback((nextValue) => {
    setChatMultimodalDraft((prev) => ({
      ...prev,
      includeCameraContext:
        typeof nextValue === 'boolean' ? nextValue : !prev.includeCameraContext,
    }));
  }, []);

  const clearChatAttachments = useCallback(() => {
    setChatMultimodalDraft((prev) => {
      if (prev.image?.previewUrl) {
        try {
          URL.revokeObjectURL(prev.image.previewUrl);
        } catch {
          // Ignore URL cleanup errors
        }
      }
      return {
        image: null,
        document: null,
        visionRecord: null,
        includeCameraContext: false,
      };
    });
  }, []);

  const removeRetainedContext = useCallback(
    async (scope = 'ALL') => {
      const normalized = String(scope || 'ALL').trim().toUpperCase();
      pendingClearScopesRef.current.add(normalized);

      if (normalized === 'ALL') {
        clearChatAttachments();
        setRetainedConversationContext(null);
      } else {
        setChatMultimodalDraft((prev) => {
          const next = { ...prev };
          if (normalized === 'DOCUMENT') next.document = null;
          if (normalized === 'VISION') next.visionRecord = null;
          if (normalized === 'IMAGE') {
            if (prev.image?.previewUrl) {
              try {
                URL.revokeObjectURL(prev.image.previewUrl);
              } catch {
                // Ignore URL cleanup errors
              }
            }
            next.image = null;
            next.visionRecord = null;
          }
          if (normalized === 'CAMERA') next.includeCameraContext = false;
          return next;
        });

        setRetainedConversationContext((prev) => {
          if (!prev) return null;
          const next = { ...prev };
          if (normalized === 'DOCUMENT') {
            delete next.document;
            if (next.activeMode === 'DOCUMENT') next.activeMode = 'GENERAL';
          }
          if (normalized === 'VISION') {
            delete next.visionRecord;
            if (next.activeMode === 'VISION') next.activeMode = 'GENERAL';
          }
          if (normalized === 'IMAGE') {
            delete next.recentImageSummary;
            delete next.visionRecord;
            if (next.activeMode === 'IMAGE' || next.activeMode === 'VISION') {
              next.activeMode = 'GENERAL';
            }
          }
          if (normalized === 'CAMERA') {
            delete next.cameraSession;
            if (next.activeMode === 'CAMERA') next.activeMode = 'GENERAL';
          }
          return next;
        });
      }

      if (activeConversationId) {
        try {
          await clearConversationContextById(activeConversationId, normalized);
          pendingClearScopesRef.current.delete(normalized);
        } catch {
          // Will also be enforced via clearContext on next chat turn
        }
      }
    },
    [activeConversationId, clearChatAttachments]
  );

  const sendMessage = useCallback(
    async (rawText, overrideMultimodal = null) => {
      const draft = chatDraftRef.current;
      const effectiveImage = overrideMultimodal?.imageFile
        ? {
            file: overrideMultimodal.imageFile,
            kind: overrideMultimodal.imageKind || 'IMAGE',
            label: overrideMultimodal.imageLabel || overrideMultimodal.imageFile.name || 'image',
            mimeType: overrideMultimodal.imageFile.type || '',
            fileSizeBytes: overrideMultimodal.imageFile.size || 0,
            previewUrl: overrideMultimodal.previewUrl || '',
          }
        : draft.image;

      const effectiveDocId = overrideMultimodal?.documentId ?? draft.document?.id ?? null;
      const effectiveVisionId = overrideMultimodal?.visionHistoryId ?? draft.visionRecord?.id ?? null;

      let effectiveCameraContext = overrideMultimodal?.cameraContext || null;
      if (!effectiveCameraContext && (overrideMultimodal?.includeCameraContext || draft.includeCameraContext)) {
        const snap = cameraSnapshotRef.current;
        effectiveCameraContext = {
          monitorState: snap.monitorState,
          observations: snap.observations,
          lastAnalysisAt: snap.lastAnalysisAt,
        };
      }

      const hasMultimodal = Boolean(
        effectiveImage?.file || effectiveDocId || effectiveVisionId || effectiveCameraContext
      );

      const trimmedText = typeof rawText === 'string' ? rawText.trim() : '';
      if (!trimmedText && !hasMultimodal) return;

      const text = trimmedText || 'Please analyze the attached visual or document context.';

      const submitFingerprint = `${activeConversationId || 'new'}::${text}::${effectiveDocId || ''}::${effectiveVisionId || ''}::${effectiveImage?.label || ''}::${Boolean(effectiveCameraContext)}`;
      const nowMs = Date.now();
      if (
        isSendingRequestRef.current &&
        lastSubmitFingerprintRef.current.key === submitFingerprint &&
        nowMs - lastSubmitFingerprintRef.current.at < 2500
      ) {
        return;
      }

      clearTimersAndRequests();
      const myRequestGen = requestGenerationRef.current;
      isSendingRequestRef.current = true;
      lastSubmitFingerprintRef.current = { key: submitFingerprint, at: nowMs };

      stopSpeaking();
      stopListening();
      if (settingsRef.current.voiceResponsesEnabled) {
        primeSpeechSynthesis();
      }
      setChatError('');
      setVoiceError('');
      setActiveToolCalls([]);

      const optimisticAttachments = [];
      if (effectiveImage?.file) {
        optimisticAttachments.push({
          kind: effectiveImage.kind || 'IMAGE',
          label: effectiveImage.label || 'Image',
          mimeType: effectiveImage.mimeType,
          fileSizeBytes: effectiveImage.fileSizeBytes,
          freshness: { status: 'FRESH' },
        });
      }
      if (effectiveVisionId) {
        optimisticAttachments.push({
          kind: 'VISION_HISTORY',
          visionHistoryId: effectiveVisionId,
          label: overrideMultimodal?.visionLabel || draft.visionRecord?.label || 'Saved Vision Analysis',
          sourceType: draft.visionRecord?.sourceType || 'IMAGE_UPLOAD',
          freshness: { status: 'RECENT' },
        });
      }
      if (effectiveDocId) {
        optimisticAttachments.push({
          kind: 'DOCUMENT',
          documentId: effectiveDocId,
          label: overrideMultimodal?.documentLabel || draft.document?.label || 'Attached Document',
          sourceType: draft.document?.fileType || 'DOCUMENT',
          pageCount: draft.document?.pageCount,
          freshness: { status: 'RECENT' },
        });
      }
      if (effectiveCameraContext) {
        const camFreshness = computeCameraFreshnessSnapshot(cameraSnapshotRef.current);
        optimisticAttachments.push({
          kind: 'CAMERA_CONTEXT',
          label:
            camFreshness.status === 'NO_RECENT_FRAME'
              ? 'Camera Session (No Recent Frame)'
              : camFreshness.isStale
                ? 'Camera Context (Stale)'
                : 'Camera Context (Recent)',
          sourceType: 'CAMERA',
          freshness: camFreshness,
        });
      }

      const pendingClearScopes = Array.from(pendingClearScopesRef.current);
      pendingClearScopesRef.current.clear();

      const draftSnapshotForRollback = overrideMultimodal ? null : draft;
      if (!overrideMultimodal) {
        setChatMultimodalDraft({
          image: null,
          document: null,
          visionRecord: null,
          includeCameraContext: false,
        });
      }

      const tempUserId = `temp-user-${Date.now()}`;
      const tempStreamId = `temp-stream-${Date.now()}`;
      const nowIso = new Date().toISOString();

      const optimisticUserMsg = {
        id: tempUserId,
        role: 'user',
        content: text,
        timestamp: nowIso,
        attachments: optimisticAttachments.length > 0 ? optimisticAttachments : undefined,
      };

      const prevMessagesSnapshot = activeMessages.filter((m) => !m.isStreaming);
      setActiveMessages([...prevMessagesSnapshot, optimisticUserMsg]);
      setStatus(ASSISTANT_STATES.THINKING);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let receivedAnyChunk = false;

      try {
        const savedConversation = await streamChatMessage({
          message: text,
          conversationId: activeConversationId,
          assistantName: settings.assistantName,
          memoryOptions: {
            enabled: settingsRef.current.memoryEnabled !== false,
            autoExtract: settingsRef.current.autoExtractMemory !== false,
            reviewBeforeSaving: Boolean(settingsRef.current.reviewMemoriesBeforeSaving),
          },
          multimodal: hasMultimodal || pendingClearScopes.length > 0
            ? {
                imageFile: effectiveImage?.file || null,
                imageKind: effectiveImage?.kind || 'IMAGE',
                documentId: effectiveDocId || undefined,
                visionHistoryId: effectiveVisionId || undefined,
                cameraContext: effectiveCameraContext || undefined,
                clearContext: pendingClearScopes.length > 0 ? pendingClearScopes : undefined,
              }
            : null,
          signal: controller.signal,
          onToolStart: (toolInfo) => {
            if (requestGenerationRef.current !== myRequestGen) return;
            setActiveToolCalls((prev) => {
              if (prev.some((t) => t.callId === toolInfo.callId)) return prev;
              return [
                ...prev,
                {
                  callId: toolInfo.callId,
                  name: toolInfo.name,
                  statusText: toolInfo.statusText || 'Running tool...',
                  status: 'running',
                  summary: '',
                  error: null,
                },
              ];
            });
          },
          onToolResult: (toolResult) => {
            if (requestGenerationRef.current !== myRequestGen) return;
            setActiveToolCalls((prev) => {
              const exists = prev.some((t) => t.callId === toolResult.callId);
              const updatedItem = {
                callId: toolResult.callId,
                name: toolResult.name,
                statusText: toolResult.statusText || toolResult.name,
                status: toolResult.success ? 'completed' : 'error',
                summary: toolResult.summary || '',
                error: toolResult.error || null,
              };
              if (!exists) return [...prev, updatedItem];
              return prev.map((t) => (t.callId === toolResult.callId ? updatedItem : t));
            });
          },
          onChunk: (chunkText) => {
            if (requestGenerationRef.current !== myRequestGen) return;
            if (!receivedAnyChunk) {
              receivedAnyChunk = true;
              setStatus(ASSISTANT_STATES.SPEAKING);
              setActiveMessages((prev) => [
                ...prev,
                {
                  id: tempStreamId,
                  role: 'assistant',
                  content: chunkText,
                  timestamp: new Date().toISOString(),
                  isStreaming: true,
                },
              ]);
            } else {
              setActiveMessages((prev) =>
                prev.map((m) =>
                  m.id === tempStreamId ? { ...m, content: m.content + chunkText } : m
                )
              );
            }
          },
          onMemorySuggestions: ({ conversationId: convId, suggestions }) => {
            if (requestGenerationRef.current !== myRequestGen) return;
            if (!Array.isArray(suggestions) || suggestions.length === 0) return;
            setPendingMemorySuggestions((prev) => [
              ...prev,
              ...suggestions.map((s) => ({
                ...s,
                conversationId: convId || s.sourceConversation || null,
                reviewState: 'pending',
              })),
            ]);
          },
        });

        if (requestGenerationRef.current !== myRequestGen) {
          return;
        }

        isSendingRequestRef.current = false;
        abortControllerRef.current = null;
        setActiveToolCalls([]);

        setActiveConversationId(savedConversation.id);
        setActiveMessages(savedConversation.messages || []);

        if (savedConversation.activeContext) {
          setRetainedConversationContext(savedConversation.activeContext);
        } else if (hasMultimodal) {
          setRetainedConversationContext((prev) => {
            const next = { ...(prev || {}), activeMode: effectiveCameraContext ? 'CAMERA' : effectiveDocId ? 'DOCUMENT' : effectiveVisionId ? 'VISION' : 'IMAGE' };
            if (effectiveDocId) {
              next.document = {
                documentId: effectiveDocId,
                label: overrideMultimodal?.documentLabel || draft.document?.label || 'Attached Document',
                fileType: draft.document?.fileType || 'DOCUMENT',
                pageCount: draft.document?.pageCount,
              };
            }
            if (effectiveVisionId) {
              next.visionRecord = {
                visionHistoryId: effectiveVisionId,
                label: overrideMultimodal?.visionLabel || draft.visionRecord?.label || 'Saved Vision Analysis',
                sourceType: draft.visionRecord?.sourceType || 'IMAGE_UPLOAD',
              };
            }
            if (effectiveImage?.file) {
              next.recentImageSummary = {
                kind: effectiveImage.kind || 'IMAGE',
                label: effectiveImage.label || 'Image',
                attachedAt: nowIso,
              };
            }
            if (effectiveCameraContext) {
              const camFresh = computeCameraFreshnessSnapshot(cameraSnapshotRef.current);
              next.cameraSession = {
                monitorState: effectiveCameraContext.monitorState || 'IDLE',
                freshnessStatus: camFresh.status,
                isStale: camFresh.isStale,
                isExpired: camFresh.isExpired,
                observationCount: camFresh.observationCount,
                lastObservationAt: camFresh.lastObservationAt,
              };
            }
            return next;
          });
        }

        const summary = toConversationSummary(savedConversation);
        setConversations((prev) => [summary, ...prev.filter((c) => c.id !== summary.id)]);

        if (draftSnapshotForRollback?.image?.previewUrl) {
          try {
            URL.revokeObjectURL(draftSnapshotForRollback.image.previewUrl);
          } catch {
            // Ignore cleanup errors
          }
        }

        const completedAssistantMsg = [...(savedConversation.messages || [])]
          .reverse()
          .find((m) => m.role === 'assistant');

        if (!completedAssistantMsg?.content) {
          logVoiceDebug('Speech skipped: no completed assistant message in response');
          setStatus(ASSISTANT_STATES.ONLINE);
        } else if (!settingsRef.current.voiceResponsesEnabled) {
          logVoiceDebug('Speech skipped after SSE done: voiceResponsesEnabled is false');
          setStatus(ASSISTANT_STATES.ONLINE);
        } else if (!speechSynthesisSupported) {
          logVoiceDebug('Speech skipped after SSE done: browser SpeechSynthesis unavailable');
          setStatus(ASSISTANT_STATES.ONLINE);
        } else {
          speakText(completedAssistantMsg.content);
        }
      } catch (err) {
        if (requestGenerationRef.current !== myRequestGen) {
          if (draftSnapshotForRollback?.image?.previewUrl) {
            try {
              URL.revokeObjectURL(draftSnapshotForRollback.image.previewUrl);
            } catch {
              // Ignore cleanup errors
            }
          }
          return;
        }
        isSendingRequestRef.current = false;
        abortControllerRef.current = null;
        setStatus(ASSISTANT_STATES.ONLINE);
        setActiveToolCalls([]);
        setActiveMessages((prev) => prev.filter((m) => m.id !== tempStreamId));

        if (err?.name !== 'AbortError') {
          setChatError(err?.message || 'Unable to complete AI request. Please try again.');
          setActiveMessages(prevMessagesSnapshot);
          if (draftSnapshotForRollback?.image) {
            setChatMultimodalDraft((prev) => ({ ...prev, image: draftSnapshotForRollback.image }));
          }
        } else if (draftSnapshotForRollback?.image?.previewUrl) {
          try {
            URL.revokeObjectURL(draftSnapshotForRollback.image.previewUrl);
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    },
    [
      activeConversationId,
      activeMessages,
      clearTimersAndRequests,
      settings.assistantName,
      speakText,
      speechSynthesisSupported,
      stopListening,
      stopSpeaking,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const registerCameraVoiceController = useCallback((controller) => {
    cameraVoiceControllerRef.current = controller;
    return () => {
      if (cameraVoiceControllerRef.current === controller) {
        cameraVoiceControllerRef.current = null;
      }
    };
  }, []);

  const handleCameraVoiceCommand = useCallback((command, transcript = '') => {
    const now = Date.now();
    const commandKey = `${command?.action || ''}:${String(transcript).toLowerCase().replace(/[^a-z0-9 ]/g, '').trim()}`;
    if (!command?.action || (lastCameraCommandRef.current.key === commandKey && now - lastCameraCommandRef.current.at < 1800)) {
      return;
    }
    lastCameraCommandRef.current = { key: commandKey, at: now };
    setVoiceVisionNotice('');

    if (command.action === 'START_MONITORING') {
      if (pendingVoiceCommandRef.current) {
        setVoiceVisionNotice('A camera confirmation is already waiting. Confirm or cancel it before giving another start command.');
        return;
      }
      const pending = {
        id: `voice-camera-${now}`,
        action: command.action,
        transcript: String(transcript).slice(0, 240),
      };
      pendingVoiceCommandRef.current = pending;
      setPendingVoiceVisionCommand(pending);
      setVoiceVisionNotice(
        'Camera monitoring needs your confirmation before the browser requests camera access.'
      );
      if (location.pathname !== '/vision' || new URLSearchParams(location.search).get('tab') !== 'camera') {
        navigate('/vision?tab=camera&monitor=true');
      }
      return;
    }

    const controller = cameraVoiceControllerRef.current;
    if (!controller) {
      if (command.action === 'ASK_SCENE') {
        const snap = cameraSnapshotRef.current;
        const cameraContext = {
          monitorState: snap.monitorState,
          observations: snap.observations,
          lastAnalysisAt: snap.lastAnalysisAt,
        };
        sendMessageRef.current?.(transcript || command.question || 'What is happening around me?', {
          cameraContext,
        });
        return;
      }
      const notice = command.action === 'STOP_MONITORING'
        ? 'Camera monitoring is already stopped.'
        : 'Open Camera Vision to use pause or resume voice commands.';
      setVoiceVisionNotice(notice);
      return;
    }

    try {
      Promise.resolve(controller.handleCommand(command))
        .then((result) => {
          if (result?.requiresStartConfirmation) {
            const pending = {
              id: `voice-camera-${Date.now()}`,
              action: result.action || 'START_MONITORING',
              transcript: String(transcript).slice(0, 240),
            };
            pendingVoiceCommandRef.current = pending;
            setPendingVoiceVisionCommand(pending);
            setVoiceVisionNotice('Camera permission is required before I can answer that scene question. Confirm to start monitoring.');
            return;
          }
          if (result?.message) setVoiceVisionNotice(result.message);
        })
        .catch(() => setVoiceVisionNotice('Unable to complete that camera voice command. Use the camera controls to try again.'));
    } catch {
      setVoiceVisionNotice('Unable to complete that camera voice command. Use the camera controls to try again.');
    }
  }, [location.pathname, location.search, navigate]);

  const confirmPendingVoiceVisionCommand = useCallback(async () => {
    const pending = pendingVoiceCommandRef.current;
    const controller = cameraVoiceControllerRef.current;
    if (!pending || !controller) {
      setVoiceVisionNotice('Camera controls are not ready yet. Please try again.');
      return false;
    }
    pendingVoiceCommandRef.current = null;
    setPendingVoiceVisionCommand(null);
    setVoiceVisionNotice('Camera access requested after your confirmation.');
    try {
      const started = await controller.confirmStart(pending);
      if (!started) {
        setVoiceVisionNotice('Camera monitoring did not start. Check the camera status and browser permission message.');
      }
      return Boolean(started);
    } catch {
      setVoiceVisionNotice('Camera monitoring could not start. Check the camera status and browser permission.');
      return false;
    }
  }, []);

  const cancelPendingVoiceVisionCommand = useCallback(() => {
    pendingVoiceCommandRef.current = null;
    lastCameraCommandRef.current = { key: '', at: 0 };
    setPendingVoiceVisionCommand(null);
    setVoiceVisionNotice('Camera activation cancelled. No camera permission was requested.');
  }, []);

  const startListening = useCallback((mode = 'CHAT') => {
    setVoiceError('');
    setVoicePermissionDenied(false);
    setLiveTranscript('');
    finalTranscriptRef.current = '';

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setVoiceError(
        'Speech recognition is not supported in this browser. Try Chrome or Edge, or continue using text chat.'
      );
      setStatus(ASSISTANT_STATES.ERROR);
      return;
    }

    // Cleanly stop any prior speech, stream, or recognition session
    stopSpeaking();
    clearTimersAndRequests();
    if (recognitionRef.current) {
      cancelledRecognitionRef.current = true;
      recognitionGenerationRef.current += 1;
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore cleanup errors
      }
      recognitionRef.current = null;
    }

    let recognition;
    try {
      recognition = new RecognitionCtor();
    } catch {
      setVoiceError('Could not initialize browser speech recognition.');
      setStatus(ASSISTANT_STATES.ERROR);
      return;
    }

    cancelledRecognitionRef.current = false;
    const recognitionGeneration = ++recognitionGenerationRef.current;
    recognitionModeRef.current = mode === 'CAMERA' ? 'CAMERA' : 'CHAT';
    let hadRecognitionError = false;

    recognition.lang = settingsRef.current.recognitionLang || 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (recognitionRef.current !== recognition || recognitionGenerationRef.current !== recognitionGeneration) return;
      setStatus(ASSISTANT_STATES.LISTENING);
    };

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition || recognitionGenerationRef.current !== recognitionGeneration) return;
      let finalText = '';
      let interimText = '';

      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript || '';
        if (result.isFinal) {
          finalText += `${transcript} `;
        } else {
          interimText += `${transcript} `;
        }
      }

      const cleanedFinal = finalText.trim();
      const cleanedInterim = interimText.trim();
      if (cleanedFinal) {
        finalTranscriptRef.current = cleanedFinal;
      }
      setLiveTranscript([cleanedFinal, cleanedInterim].filter(Boolean).join(' ').trim());
    };

    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition || recognitionGenerationRef.current !== recognitionGeneration) return;
      const mapped = mapRecognitionError(event?.error);
      if (!mapped) return;

      hadRecognitionError = true;
      setVoiceError(mapped.message);
      setVoicePermissionDenied(Boolean(mapped.isPermissionError));
      setStatus(ASSISTANT_STATES.ERROR);
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      if (recognitionGenerationRef.current !== recognitionGeneration) return;
      setLiveTranscript('');

      if (cancelledRecognitionRef.current || hadRecognitionError) {
        return;
      }

      const captured = finalTranscriptRef.current.trim();
      finalTranscriptRef.current = '';

      if (captured) {
        const isVisionPage = Boolean(cameraVoiceControllerRef.current);
        const cameraCommand =
          parseCameraVoiceCommand(captured) ||
          (recognitionModeRef.current === 'CAMERA' || isVisionPage
            ? parseCameraSceneFollowUp(captured)
            : null);

        if (cameraCommand) {
          if (cameraCommand.action === 'ASK_SCENE' && !isVisionPage && recognitionModeRef.current === 'CHAT') {
            // Unified multimodal conversation from Home: include bounded camera session context + any active draft attachments
            const snap = cameraSnapshotRef.current;
            sendMessageRef.current?.(captured, {
              cameraContext: {
                monitorState: snap.monitorState,
                observations: snap.observations,
                lastAnalysisAt: snap.lastAnalysisAt,
              },
              imageFile: chatDraftRef.current.image?.file || null,
              imageKind: chatDraftRef.current.image?.kind || 'IMAGE',
              imageLabel: chatDraftRef.current.image?.label || '',
              documentId: chatDraftRef.current.document?.id || null,
              documentLabel: chatDraftRef.current.document?.label || '',
              visionHistoryId: chatDraftRef.current.visionRecord?.id || null,
              visionLabel: chatDraftRef.current.visionRecord?.label || '',
            });
            return;
          }
          setStatus(ASSISTANT_STATES.ONLINE);
          handleCameraVoiceCommand(cameraCommand, captured);
          return;
        }
        if (recognitionModeRef.current === 'CAMERA') {
          setStatus(ASSISTANT_STATES.ONLINE);
          setVoiceVisionNotice('I did not recognize a camera command. Try start, stop, pause, resume, or ask what is happening around you.');
          return;
        }
        if (settingsRef.current.autoSubmitVoice) {
          sendMessageRef.current?.(captured);
        } else {
          setChatInput((prev) => (prev.trim() ? `${prev.trim()} ${captured}` : captured));
          setStatus(ASSISTANT_STATES.ONLINE);
        }
      } else {
        setStatus((prev) => (prev === ASSISTANT_STATES.LISTENING ? ASSISTANT_STATES.ONLINE : prev));
      }
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      if (recognitionGenerationRef.current !== recognitionGeneration) return;
      setVoiceError('Unable to start microphone listening. Please try again.');
      setStatus(ASSISTANT_STATES.ERROR);
    }
  }, [clearTimersAndRequests, handleCameraVoiceCommand, stopSpeaking]);

  const toggleListening = useCallback(() => {
    if (status === ASSISTANT_STATES.LISTENING) {
      stopListening();
      return;
    }
    startListening();
  }, [startListening, status, stopListening]);

  const clearVoiceError = useCallback(() => {
    setVoiceError('');
    setVoicePermissionDenied(false);
    setStatus((prev) => (prev === ASSISTANT_STATES.ERROR ? ASSISTANT_STATES.ONLINE : prev));
  }, []);

  const confirmDeleteTaskAction = useCallback(async (actionKey, taskId) => {
    setResolvedActions((prev) => ({
      ...prev,
      [actionKey]: { state: 'processing' },
    }));
    try {
      await deleteTask(taskId);
      setResolvedActions((prev) => ({
        ...prev,
        [actionKey]: { state: 'confirmed' },
      }));
    } catch (err) {
      setResolvedActions((prev) => ({
        ...prev,
        [actionKey]: {
          state: 'error',
          message: err?.response?.data?.message || 'Failed to delete task.',
        },
      }));
    }
  }, []);

  const cancelDeleteTaskAction = useCallback((actionKey) => {
    setResolvedActions((prev) => ({
      ...prev,
      [actionKey]: { state: 'cancelled' },
    }));
  }, []);

  const approveMemorySuggestion = useCallback(async (suggestion) => {
    if (!suggestion?.tempId) return;
    setPendingMemorySuggestions((prev) =>
      prev.map((item) =>
        item.tempId === suggestion.tempId ? { ...item, reviewState: 'saving' } : item
      )
    );
    try {
      await createMemory({
        content: suggestion.content,
        category: suggestion.category || 'GENERAL',
        importance: suggestion.importance ?? 5,
        confidence: suggestion.confidence ?? 0.85,
        tags: suggestion.tags || [],
        sourceConversation: suggestion.sourceConversation || suggestion.conversationId || null,
      });
      setPendingMemorySuggestions((prev) =>
        prev.map((item) =>
          item.tempId === suggestion.tempId ? { ...item, reviewState: 'saved' } : item
        )
      );
    } catch (err) {
      setPendingMemorySuggestions((prev) =>
        prev.map((item) =>
          item.tempId === suggestion.tempId
            ? {
                ...item,
                reviewState: 'error',
                errorMessage: err?.response?.data?.message || 'Unable to save memory.',
              }
            : item
        )
      );
    }
  }, []);

  const dismissMemorySuggestion = useCallback((tempId) => {
    setPendingMemorySuggestions((prev) => prev.filter((item) => item.tempId !== tempId));
  }, []);

  const clearAllMemories = useCallback(async () => {
    const res = await clearAllMemoriesApi();
    setPendingMemorySuggestions([]);
    return res;
  }, []);

  const startNewConversation = useCallback(() => {
    conversationLoadGenRef.current += 1;
    clearTimersAndRequests();
    stopListening();
    stopSpeaking();
    clearChatAttachments();
    pendingClearScopesRef.current.clear();
    setRetainedConversationContext(null);
    setChatError('');
    setVoiceError('');
    setActiveToolCalls([]);
    setStatus(ASSISTANT_STATES.ONLINE);
    setActiveConversationId(null);
    setActiveMessages([]);
    setIsMobileMenuOpen(false);
  }, [clearChatAttachments, clearTimersAndRequests, stopListening, stopSpeaking]);

  const selectConversation = useCallback(
    async (id) => {
      const myLoadGen = ++conversationLoadGenRef.current;
      clearTimersAndRequests();
      stopListening();
      stopSpeaking();
      clearChatAttachments();
      pendingClearScopesRef.current.clear();
      setChatError('');
      setVoiceError('');
      setActiveToolCalls([]);
      setStatus(ASSISTANT_STATES.ONLINE);
      setActiveConversationId(id);
      setIsMobileMenuOpen(false);
      setIsLoadingConversation(true);

      try {
        const detail = await fetchConversationById(id);
        if (conversationLoadGenRef.current !== myLoadGen) return;
        setActiveMessages(detail?.messages || []);
        setRetainedConversationContext(detail?.activeContext || null);
      } catch (err) {
        if (conversationLoadGenRef.current !== myLoadGen) return;
        setChatError(err?.response?.data?.message || 'Failed to load conversation.');
        setActiveMessages([]);
        setRetainedConversationContext(null);
      } finally {
        if (conversationLoadGenRef.current === myLoadGen) {
          setIsLoadingConversation(false);
        }
      }
    },
    [clearChatAttachments, clearTimersAndRequests, stopListening, stopSpeaking]
  );

  const renameConversation = useCallback(async (id, newTitle) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return null;
    const updated = await renameConversationById(id, trimmed);
    if (updated) {
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, ...updated } : c))
      );
    }
    return updated;
  }, []);

  const deleteConversation = useCallback(
    async (id) => {
      await deleteConversationById(id);
      setConversations((prev) => prev.filter((conv) => conv.id !== id));
      if (activeConversationId === id) {
        clearTimersAndRequests();
        stopListening();
        stopSpeaking();
        clearChatAttachments();
        pendingClearScopesRef.current.clear();
        setRetainedConversationContext(null);
        setActiveToolCalls([]);
        setStatus(ASSISTANT_STATES.ONLINE);
        setActiveConversationId(null);
        setActiveMessages([]);
      }
    },
    [activeConversationId, clearChatAttachments, clearTimersAndRequests, stopListening, stopSpeaking]
  );

  const clearCurrentConversation = useCallback(async () => {
    clearTimersAndRequests();
    stopListening();
    stopSpeaking();
    clearChatAttachments();
    pendingClearScopesRef.current.clear();
    setRetainedConversationContext(null);
    setChatError('');
    setActiveToolCalls([]);
    setStatus(ASSISTANT_STATES.ONLINE);
    if (!activeConversationId) {
      setActiveMessages([]);
      return;
    }
    await deleteConversation(activeConversationId);
  }, [activeConversationId, clearChatAttachments, clearTimersAndRequests, deleteConversation, stopListening, stopSpeaking]);

  const clearAllHistory = useCallback(async () => {
    clearTimersAndRequests();
    stopListening();
    stopSpeaking();
    clearChatAttachments();
    pendingClearScopesRef.current.clear();
    setRetainedConversationContext(null);
    setChatError('');
    setActiveToolCalls([]);
    setStatus(ASSISTANT_STATES.ONLINE);
    const ids = conversations.map((c) => c.id);
    await Promise.all(ids.map((id) => deleteConversationById(id)));
    setConversations([]);
    setActiveConversationId(null);
    setActiveMessages([]);
  }, [clearChatAttachments, clearTimersAndRequests, conversations, stopListening, stopSpeaking]);

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const restoreVoiceDefaults = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      voiceId: DEFAULT_SETTINGS.voiceId,
      voiceRate: DEFAULT_SETTINGS.voiceRate,
      voicePitch: DEFAULT_SETTINGS.voicePitch,
      voiceResponsesEnabled: DEFAULT_SETTINGS.voiceResponsesEnabled,
      speechVoiceURI: DEFAULT_SETTINGS.speechVoiceURI,
      recognitionLang: DEFAULT_SETTINGS.recognitionLang,
      autoSubmitVoice: DEFAULT_SETTINGS.autoSubmitVoice,
    }));
  }, []);

  const selectedVoiceInfo = useMemo(
    () =>
      resolveVoiceSelection(
        availableVoices,
        settings.speechVoiceURI,
        settings.recognitionLang || DEFAULT_SETTINGS.recognitionLang
      ),
    [availableVoices, settings.recognitionLang, settings.speechVoiceURI]
  );

  const pushToast = useCallback((toastInput) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nextToast = {
      id,
      title: toastInput.title || 'Notification',
      message: toastInput.message || '',
      category: toastInput.category || 'SYSTEM',
      priority: toastInput.priority || 'MEDIUM',
    };
    setToasts((prev) => [nextToast, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await fetchNotificationsApi();
      setNotifications(res.notifications);
      setUnreadNotificationCount(res.unreadCount);
    } catch {
      // Handled gracefully
    } finally {
      setIsLoadingNotifications(false);
    }
  }, []);

  const markNotificationRead = useCallback(async (id) => {
    const res = await markNotificationReadApi(id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: res?.notification?.readAt } : n))
    );
    if (typeof res?.unreadCount === 'number') {
      setUnreadNotificationCount(res.unreadCount);
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    await markAllNotificationsReadApi();
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
    setUnreadNotificationCount(0);
  }, []);

  const deleteNotification = useCallback(async (id) => {
    const res = await deleteNotificationApi(id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (typeof res?.unreadCount === 'number') {
      setUnreadNotificationCount(res.unreadCount);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function initNotifications() {
      try {
        const res = await fetchNotificationsApi();
        if (active) {
          setNotifications(res.notifications);
          setUnreadNotificationCount(res.unreadCount);
        }
      } catch {
        // Ignore on initial auth errors
      } finally {
        if (active) setIsLoadingNotifications(false);
      }
    }
    initNotifications();

    const unsubscribe = subscribeToNotificationStream({
      onConnected: (payload) => {
        if (active && typeof payload?.unreadCount === 'number') {
          setUnreadNotificationCount(payload.unreadCount);
        }
      },
      onNotification: (payload) => {
        if (!active || !payload?.notification) return;
        const notif = payload.notification;
        const cfg = settingsRef.current;

        if (cfg.notificationsEnabled === false) return;
        if (notif.category === 'REMINDER' && cfg.notifyReminderAlerts === false) return;
        if (notif.category === 'TASK' && cfg.notifyTaskAlerts === false) return;

        setNotifications((prev) => [notif, ...prev.filter((n) => n.id !== notif.id)].slice(0, 50));
        if (typeof payload.unreadCount === 'number') {
          setUnreadNotificationCount(payload.unreadCount);
        }

        if (cfg.toastNotificationsEnabled !== false) {
          pushToast(notif);
        }

        if (
          notif.category === 'REMINDER' &&
          cfg.voiceResponsesEnabled &&
          cfg.notifyReminderAlerts !== false &&
          statusRef.current === ASSISTANT_STATES.ONLINE
        ) {
          speakTextRef.current?.(`Reminder alert: ${notif.title}. ${notif.message || ''}`);
        }

        if (
          cfg.browserNotificationsEnabled === true &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          window.Notification.permission === 'granted'
        ) {
          try {
            new window.Notification(notif.title, {
              body: notif.message,
              tag: notif.id,
            });
          } catch {
            // Ignore browser Notification runtime issues
          }
        }
      },
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [pushToast]);

  const value = {
    settings,
    updateSettings,
    resetSettings,
    status,
    setStatus,
    conversations,
    activeConversation,
    activeConversationId,
    activeMessages,
    activeToolCalls,
    resolvedActions,
    confirmDeleteTaskAction,
    cancelDeleteTaskAction,
    pendingMemorySuggestions,
    approveMemorySuggestion,
    dismissMemorySuggestion,
    clearAllMemories,
    // Proactive Notifications & Toasts
    notifications,
    unreadNotificationCount,
    isLoadingNotifications,
    toasts,
    pushToast,
    dismissToast,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    isLoadingConversations,
    isLoadingConversation,
    chatError,
    setChatError,
    refreshConversations,
    sendMessage,
    stopResponse,
    // Multimodal draft, continuity & camera session context (Phase 7E-D / 7E-E)
    cameraSessionSnapshot,
    updateCameraSessionSnapshot,
    retainedConversationContext,
    removeRetainedContext,
    chatMultimodalDraft,
    attachChatImage,
    removeChatImage,
    attachChatDocument,
    removeChatDocument,
    attachChatVisionRecord,
    removeChatVisionRecord,
    toggleChatCameraContext,
    clearChatAttachments,
    // Voice APIs & state
    chatInput,
    setChatInput,
    speechRecognitionSupported,
    speechSynthesisSupported,
    availableVoices,
    selectedVoiceInfo,
    restoreVoiceDefaults,
    liveTranscript,
    voiceError,
    voicePermissionDenied,
    pendingVoiceVisionCommand,
    voiceVisionNotice,
    clearVoiceError,
    isSpeakingAudio,
    startListening,
    stopListening,
    toggleListening,
    registerCameraVoiceController,
    confirmPendingVoiceVisionCommand,
    cancelPendingVoiceVisionCommand,
    clearVoiceVisionNotice: () => setVoiceVisionNotice(''),
    speakText,
    stopSpeaking,
    // Navigation & layout
    startNewConversation,
    selectConversation,
    renameConversation,
    clearCurrentConversation,
    deleteConversation,
    clearAllHistory,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isMobileMenuOpen,
    setIsMobileMenuOpen,
  };

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}
