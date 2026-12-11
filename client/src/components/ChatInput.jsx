import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Camera,
  Eye,
  FileText,
  ImagePlus,
  Layers,
  Loader2,
  Mic,
  MicOff,
  Send,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAssistant } from '../hooks/useAssistant';
import { ASSISTANT_STATES } from '../services/assistantConfig';
import { listDocumentsApi } from '../services/documentService';
import { fetchVisionHistoryApi } from '../services/visionService';
import VoiceVisualizer from './VoiceVisualizer';

const MAX_CHAT_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_CHAT_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function computeCameraBadge(snapshot, nowMs) {
  const obsList = Array.isArray(snapshot?.observations) ? snapshot.observations : [];
  if (obsList.length === 0) {
    return { status: 'NO_RECENT_FRAME', label: 'No Recent Frame', tone: 'border-amber-400/35 bg-amber-500/10 text-amber-200' };
  }
  const latest = obsList[obsList.length - 1];
  const ts = latest?.timestamp
    ? Date.parse(latest.timestamp)
    : snapshot?.lastAnalysisAt
      ? Date.parse(snapshot.lastAnalysisAt)
      : snapshot?.lastObservationAt
        ? Date.parse(snapshot.lastObservationAt)
        : NaN;
  const ageMs = Number.isFinite(ts) ? Math.max(0, nowMs - ts) : null;
  if (ageMs !== null && ageMs > 900000) {
    return { status: 'EXPIRED', label: 'Expired', tone: 'border-rose-400/35 bg-rose-500/12 text-rose-200' };
  }
  const isStale = ageMs === null || ageMs > 300000;
  return isStale
    ? { status: 'STALE', label: `Stale (${obsList.length} obs)`, tone: 'border-amber-400/35 bg-amber-500/12 text-amber-200' }
    : { status: 'RECENT', label: `Recent (${obsList.length} obs)`, tone: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200' };
}

function computeRetainedCameraStatus(camSession, nowMs) {
  if (!camSession) return null;
  if (camSession.isExpired || camSession.freshnessStatus === 'EXPIRED') {
    return { status: 'EXPIRED', label: 'Expired', tone: 'border-rose-400/35 bg-rose-500/12 text-rose-200' };
  }
  if (camSession.freshnessStatus === 'NO_RECENT_FRAME' || (camSession.observationCount || 0) === 0) {
    return { status: 'NO_RECENT_FRAME', label: 'No Recent Frame', tone: 'border-amber-400/35 bg-amber-500/10 text-amber-200' };
  }
  const ts = camSession.lastObservationAt ? Date.parse(camSession.lastObservationAt) : NaN;
  const ageMs = Number.isFinite(ts) ? Math.max(0, nowMs - ts) : null;
  if (ageMs !== null && ageMs > 900000) {
    return { status: 'EXPIRED', label: 'Expired', tone: 'border-rose-400/35 bg-rose-500/12 text-rose-200' };
  }
  const isStale = Boolean(camSession.isStale) || ageMs === null || ageMs > 300000;
  const count = camSession.observationCount || (Array.isArray(camSession.observations) ? camSession.observations.length : 1);
  return isStale
    ? { status: 'STALE', label: `Stale (${count} obs)`, tone: 'border-amber-400/35 bg-amber-500/12 text-amber-200' }
    : { status: 'RECENT', label: `Recent (${count} obs)`, tone: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200' };
}

export default function ChatInput() {
  const {
    status,
    chatInput,
    setChatInput,
    sendMessage,
    stopResponse,
    toggleListening,
    stopListening,
    stopSpeaking,
    isSpeakingAudio,
    liveTranscript,
    voiceError,
    voicePermissionDenied,
    voiceVisionNotice,
    clearVoiceVisionNotice,
    clearVoiceError,
    speechRecognitionSupported,
    settings,
    chatMultimodalDraft,
    retainedConversationContext,
    removeRetainedContext,
    cameraSessionSnapshot,
    attachChatImage,
    removeChatImage,
    attachChatDocument,
    removeChatDocument,
    attachChatVisionRecord,
    removeChatVisionRecord,
    toggleChatCameraContext,
  } = useAssistant();

  const textareaRef = useRef(null);
  const imageInputRef = useRef(null);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [contextTab, setContextTab] = useState('DOCUMENTS');
  const [contextLoading, setContextLoading] = useState(false);
  const [contextDocs, setContextDocs] = useState([]);
  const [contextVision, setContextVision] = useState([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [clockMs, setClockMs] = useState(() => Date.now());

  const isListening = status === ASSISTANT_STATES.LISTENING;
  const isThinking = status === ASSISTANT_STATES.THINKING;

  const retainedDoc =
    !chatMultimodalDraft?.document?.id && retainedConversationContext?.document?.documentId
      ? retainedConversationContext.document
      : null;
  const retainedVision =
    !chatMultimodalDraft?.visionRecord?.id && retainedConversationContext?.visionRecord?.visionHistoryId
      ? retainedConversationContext.visionRecord
      : null;
  const retainedImg =
    !chatMultimodalDraft?.image?.file && retainedConversationContext?.recentImageSummary?.label
      ? retainedConversationContext.recentImageSummary
      : null;
  const retainedCam =
    !chatMultimodalDraft?.includeCameraContext &&
    retainedConversationContext?.cameraSession?.freshnessStatus &&
    retainedConversationContext.cameraSession.freshnessStatus !== 'NONE'
      ? retainedConversationContext.cameraSession
      : null;

  const hasMultimodalAttachments = Boolean(
    chatMultimodalDraft?.image?.file ||
      chatMultimodalDraft?.document?.id ||
      chatMultimodalDraft?.visionRecord?.id ||
      chatMultimodalDraft?.includeCameraContext
  );
  const hasRetainedContext = Boolean(retainedDoc || retainedVision || retainedImg || retainedCam);
  const hasAnyVisibleContext = hasMultimodalAttachments || hasRetainedContext;

  useEffect(() => {
    if (!hasAnyVisibleContext && !contextMenuOpen) return undefined;
    const timer = setInterval(() => setClockMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [hasAnyVisibleContext, contextMenuOpen]);

  const cameraBadge = computeCameraBadge(cameraSessionSnapshot, clockMs);
  const retainedCamBadge = computeRetainedCameraStatus(retainedCam, clockMs);
  const retainedImgExpired = Boolean(
    retainedImg?.expiresAt && clockMs > Date.parse(retainedImg.expiresAt)
  );
  const retainedVisionExpired = Boolean(
    retainedVision?.expiresAt && clockMs > Date.parse(retainedVision.expiresAt)
  );

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [chatInput]);

  const handleToggleContextMenu = async () => {
    const nextOpen = !contextMenuOpen;
    setContextMenuOpen(nextOpen);
    if (!nextOpen) return;
    setContextLoading(true);
    try {
      const [docs, vision] = await Promise.all([
        listDocumentsApi({ limit: 15 }).catch(() => []),
        fetchVisionHistoryApi('ALL').catch(() => []),
      ]);
      setContextDocs(Array.isArray(docs) ? docs : []);
      setContextVision(Array.isArray(vision) ? vision.slice(0, 15) : []);
    } finally {
      setContextLoading(false);
    }
  };

  const handleImageFileSelect = (file) => {
    setAttachmentError('');
    if (!file) return;
    const mime = String(file.type || '').toLowerCase();
    if (!ALLOWED_CHAT_IMAGE_MIMES.has(mime)) {
      setAttachmentError('Unsupported image format. Please choose a JPEG, PNG, or WEBP image.');
      return;
    }
    if (file.size <= 0) {
      setAttachmentError('Selected image file is empty.');
      return;
    }
    if (file.size > MAX_CHAT_IMAGE_BYTES) {
      setAttachmentError('Image exceeds the 4 MB chat upload limit.');
      return;
    }
    attachChatImage(file, 'IMAGE');
  };

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if ((!chatInput.trim() && !hasMultimodalAttachments) || isThinking) return;
    const textToSend = chatInput;
    setChatInput('');
    setAttachmentError('');
    setContextMenuOpen(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    sendMessage(textToSend);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="shrink-0 border-t border-cyan-400/12 bg-[#040916]/85 px-3 py-3 backdrop-blur-xl sm:px-6 sm:py-4">
      <div className="mx-auto max-w-3xl">
        {voiceVisionNotice && (
          <div role="status" className="mb-2 rounded-xl border border-cyan-400/25 bg-cyan-500/8 px-3.5 py-2 text-xs text-cyan-100">
            <div className="flex items-start justify-between gap-3">
              <span>{voiceVisionNotice}</span>
              <button type="button" onClick={clearVoiceVisionNotice} aria-label="Dismiss camera voice status">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {/* Voice Error / Permission Banner */}
        <AnimatePresence>
          {voiceError && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              role="alert"
              className="mb-2.5 flex items-start justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div>
                  <div>{voiceError}</div>
                  {voicePermissionDenied && (
                    <div className="mt-1 font-mono text-[10px] text-rose-300/90">
                      Tip: Microphone audio stays strictly in your browser and is never sent to the
                      server.
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={clearVoiceError}
                className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20 hover:text-white"
                aria-label="Dismiss voice notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Live Listening & Transcript Banner */}
        <AnimatePresence>
          {isListening && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mb-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/40 bg-sky-500/12 px-3.5 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-sky-300 shadow-[0_0_12px_#38bdf8]" />
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10px] tracking-wider text-sky-300 uppercase">
                    Listening ({settings.recognitionLang || 'en-IN'})
                    {settings.autoSubmitVoice ? ' · Auto-Send On' : ' · Draft Mode'}
                  </div>
                  <div className="truncate text-xs text-slate-100">
                    {liveTranscript || 'Speak clearly into your microphone...'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <VoiceVisualizer status={status} compact />
                <button
                  type="button"
                  onClick={stopListening}
                  className="rounded-lg border border-sky-300/40 bg-sky-500/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-sky-100 hover:bg-sky-500/30"
                >
                  Stop Mic
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Spoken Audio Banner */}
        <AnimatePresence>
          {isSpeakingAudio && !isListening && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2"
            >
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4 animate-pulse text-emerald-300" />
                <span className="font-mono text-xs text-emerald-200">
                  {settings.assistantName} is speaking response...
                </span>
              </div>
              <div className="flex items-center gap-2">
                <VoiceVisualizer status={ASSISTANT_STATES.SPEAKING} compact />
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/45 bg-rose-500/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-rose-100 hover:bg-rose-500/35"
                >
                  <VolumeX className="h-3 w-3" />
                  Stop Speaking
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Attachment Validation Notice */}
        {attachmentError && (
          <div role="alert" className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2 text-xs text-rose-200">
            <span>{attachmentError}</span>
            <button type="button" onClick={() => setAttachmentError('')} aria-label="Dismiss attachment error">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Active & Retained Multimodal Context Bar */}
        {hasAnyVisibleContext && (
          <div
            role="region"
            aria-label="Active conversation context"
            className="mb-2 flex flex-wrap items-center gap-2"
          >
            {chatMultimodalDraft.image?.file && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1.5 text-xs text-cyan-100">
                {chatMultimodalDraft.image.previewUrl ? (
                  <img
                    src={chatMultimodalDraft.image.previewUrl}
                    alt={chatMultimodalDraft.image.label}
                    className="h-6 w-6 rounded object-cover"
                  />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-cyan-300" />
                )}
                <span className="max-w-[160px] truncate">{chatMultimodalDraft.image.label}</span>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] text-emerald-200">
                  FRESH
                </span>
                <button
                  type="button"
                  onClick={removeChatImage}
                  aria-label="Remove attached image"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedImg && (
              <div
                className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                  retainedImgExpired
                    ? 'border-rose-400/35 bg-rose-500/10 text-rose-100'
                    : 'border-cyan-400/25 bg-cyan-500/8 text-cyan-100'
                }`}
              >
                <ImagePlus className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                <span className="max-w-[160px] truncate">{retainedImg.label}</span>
                <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[9px] uppercase">
                  {retainedImgExpired ? 'EXPIRED' : 'RETAINED'}
                </span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('IMAGE')}
                  aria-label="Remove retained image context"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {chatMultimodalDraft.document?.id && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-blue-400/35 bg-blue-500/10 px-2.5 py-1.5 text-xs text-blue-100">
                <FileText className="h-3.5 w-3.5 text-blue-300" />
                <span className="max-w-[180px] truncate">{chatMultimodalDraft.document.label}</span>
                <span className="font-mono text-[9px] text-blue-200/80">
                  {chatMultimodalDraft.document.fileType} · {chatMultimodalDraft.document.pageCount}p
                </span>
                <button
                  type="button"
                  onClick={removeChatDocument}
                  aria-label="Remove attached document"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedDoc && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-blue-400/25 bg-blue-500/8 px-2.5 py-1.5 text-xs text-blue-100">
                <FileText className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                <span className="max-w-[180px] truncate">{retainedDoc.label}</span>
                <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[9px] text-blue-200 uppercase">
                  RETAINED
                </span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('DOCUMENT')}
                  aria-label="Remove retained document context"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {chatMultimodalDraft.visionRecord?.id && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/35 bg-indigo-500/10 px-2.5 py-1.5 text-xs text-indigo-100">
                <Eye className="h-3.5 w-3.5 text-indigo-300" />
                <span className="max-w-[170px] truncate">{chatMultimodalDraft.visionRecord.label}</span>
                <button
                  type="button"
                  onClick={removeChatVisionRecord}
                  aria-label="Remove vision reference"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedVision && (
              <div
                className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                  retainedVisionExpired
                    ? 'border-rose-400/35 bg-rose-500/10 text-rose-100'
                    : 'border-indigo-400/25 bg-indigo-500/8 text-indigo-100'
                }`}
              >
                <Eye className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                <span className="max-w-[170px] truncate">{retainedVision.label}</span>
                <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[9px] uppercase">
                  {retainedVisionExpired ? 'EXPIRED' : 'RETAINED'}
                </span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('VISION')}
                  aria-label="Remove retained vision context"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {chatMultimodalDraft.includeCameraContext && (
              <div className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${cameraBadge.tone}`}>
                <Camera className="h-3.5 w-3.5" />
                <span>Camera Scene · {cameraBadge.label}</span>
                <button
                  type="button"
                  onClick={() => toggleChatCameraContext(false)}
                  aria-label="Remove camera context"
                  className="opacity-75 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedCam && retainedCamBadge && (
              <div className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${retainedCamBadge.tone}`}>
                <Camera className="h-3.5 w-3.5" />
                <span>Camera · {retainedCamBadge.label}</span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('CAMERA')}
                  aria-label="Remove retained camera context"
                  className="opacity-75 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void removeRetainedContext('ALL')}
              aria-label="Clear all active context"
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/70 px-2.5 py-1.5 font-mono text-[10px] text-slate-300 transition hover:border-rose-400/40 hover:text-rose-200"
            >
              Clear context
            </button>
          </div>
        )}

        {/* Multimodal Context Picker Popover */}
        {contextMenuOpen && (
          <div
            role="dialog"
            aria-label="Attach multimodal context"
            className="mb-2.5 rounded-2xl border border-cyan-400/25 bg-[#071024]/95 p-3 shadow-xl backdrop-blur-xl"
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'DOCUMENTS', label: 'Documents' },
                  { id: 'VISION', label: 'Vision History' },
                  { id: 'CAMERA', label: 'Camera Context' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setContextTab(tab.id)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[10px] uppercase transition ${
                      contextTab === tab.id
                        ? 'bg-cyan-500/25 text-cyan-100 border border-cyan-400/40'
                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setContextMenuOpen(false)}
                aria-label="Close multimodal context picker"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {contextTab === 'DOCUMENTS' && (
              <div className="jarvis-scroll max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {contextLoading ? (
                  <div className="flex items-center gap-2 py-3 text-xs text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Loading your uploaded documents...
                  </div>
                ) : contextDocs.length === 0 ? (
                  <p className="py-2 text-xs text-slate-400">
                    No uploaded documents yet. Upload PDF, DOCX, or TXT files in Vision Workspace → Document Intelligence.
                  </p>
                ) : (
                  contextDocs.map((doc) => {
                    const isSelected = chatMultimodalDraft.document?.id === (doc.id || doc._id);
                    return (
                      <button
                        key={doc.id || doc._id}
                        type="button"
                        onClick={() => {
                          attachChatDocument(doc);
                          setContextMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          isSelected
                            ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100'
                            : 'border-white/10 bg-slate-900/60 text-slate-200 hover:border-cyan-400/35'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                          <span className="truncate">{doc.fileName}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {doc.fileType} · {doc.pageCount || 1}p
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {contextTab === 'VISION' && (
              <div className="jarvis-scroll max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {contextLoading ? (
                  <div className="flex items-center gap-2 py-3 text-xs text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Loading your saved vision analyses...
                  </div>
                ) : contextVision.length === 0 ? (
                  <p className="py-2 text-xs text-slate-400">
                    No saved vision analyses yet. Analyze an image, screen, or camera snapshot in Vision Workspace first.
                  </p>
                ) : (
                  contextVision.map((item) => {
                    const isSelected = chatMultimodalDraft.visionRecord?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          attachChatVisionRecord(item);
                          setContextMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          isSelected
                            ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100'
                            : 'border-white/10 bg-slate-900/60 text-slate-200 hover:border-cyan-400/35'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Eye className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                          <span className="truncate">{item.fileName}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {item.sourceType}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {contextTab === 'CAMERA' && (
              <div className="space-y-2 text-xs text-slate-200">
                <p className="text-slate-400">
                  Attach bounded text summaries from your current camera monitoring session ({cameraBadge.label}). Raw camera frames are never stored in conversations.
                </p>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-900/65 px-3 py-2">
                  <span className="font-mono text-[11px]">{cameraBadge.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      toggleChatCameraContext();
                      setContextMenuOpen(false);
                    }}
                    className={`rounded-lg border px-3 py-1 font-mono text-[10px] font-semibold transition ${
                      chatMultimodalDraft.includeCameraContext
                        ? 'border-rose-400/40 bg-rose-500/15 text-rose-100'
                        : 'border-cyan-400/45 bg-cyan-500/20 text-cyan-100'
                    }`}
                  >
                    {chatMultimodalDraft.includeCameraContext ? 'Detach Camera Context' : 'Attach Camera Context'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Main Input Console */}
        <form
          onSubmit={handleSubmit}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const droppedFile = e.dataTransfer?.files?.[0];
            if (droppedFile) handleImageFileSelect(droppedFile);
          }}
          className="glass-panel flex min-w-0 items-end gap-1.5 rounded-2xl border-cyan-400/25 p-2 transition focus-within:border-cyan-400/55 focus-within:shadow-[0_0_26px_-6px_rgba(0,229,255,0.3)] sm:gap-2"
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImageFileSelect(file);
              e.target.value = '';
            }}
          />

          {/* Attach Image Button */}
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-slate-900/70 text-slate-300 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200 sm:w-10"
            aria-label="Attach image to chat"
            title="Attach JPEG, PNG, or WEBP image (max 4 MB)"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          {/* Attach Multimodal Context Button */}
          <button
            type="button"
            onClick={() => void handleToggleContextMenu()}
            className={`flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border transition sm:w-10 ${
              contextMenuOpen ||
              chatMultimodalDraft.document?.id ||
              chatMultimodalDraft.visionRecord?.id ||
              chatMultimodalDraft.includeCameraContext
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                : 'border-white/10 bg-slate-900/70 text-slate-300 hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200'
            }`}
            aria-label="Attach document, vision, or camera context"
            title="Attach document, saved vision analysis, or camera scene context"
          >
            <Layers className="h-4 w-4" />
          </button>
          {/* Voice Activation Button */}
          <button
            type="button"
            onClick={toggleListening}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
              isListening
                ? 'border-sky-300/70 bg-sky-500/25 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.4)]'
                : !speechRecognitionSupported
                  ? 'border-white/10 bg-slate-900/50 text-slate-500 hover:border-amber-400/40 hover:text-amber-200'
                  : 'border-white/10 bg-slate-900/70 text-slate-300 hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200'
            }`}
            aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
            title={
              !speechRecognitionSupported
                ? 'Speech recognition unsupported in this browser'
                : isListening
                  ? 'Stop listening'
                  : `Speak command (${settings.recognitionLang || 'en-IN'})`
            }
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Transmit command to ${settings.assistantName}...`}
            className="jarvis-scroll max-h-[150px] min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />

          {/* Stop Speaking Button */}
          {isSpeakingAudio && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 transition hover:border-amber-300/70 hover:bg-amber-500/25"
              aria-label="Stop speaking"
              title="Stop spoken response"
            >
              <VolumeX className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Mute</span>
            </button>
          )}

          {/* Stop Generation / Listening Button */}
          {(isThinking || isListening) && (
            <button
              type="button"
              onClick={isListening ? stopListening : stopResponse}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-500/15 px-3 text-xs font-semibold text-rose-200 transition hover:border-rose-300/70 hover:bg-rose-500/25"
              aria-label={isListening ? 'Stop listening' : 'Stop response'}
              title={isListening ? 'Stop listening' : 'Stop AI generation'}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span className="hidden sm:inline">Stop</span>
            </button>
          )}

          {/* Send Message Button */}
          <button
            type="submit"
            disabled={(!chatInput.trim() && !hasMultimodalAttachments) || isThinking}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-cyan-400/45 bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(0,229,255,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>

        <div className="mt-1.5 flex items-center justify-between px-1 font-mono text-[10px] text-slate-500">
          <span>Enter to send · Shift+Enter for new line</span>
          <span className="hidden sm:inline">
            {settings.voiceResponsesEnabled ? 'Voice Output: On' : 'Voice Output: Muted'} ·{' '}
            {settings.recognitionLang || 'en-IN'}
          </span>
        </div>
      </div>
    </div>
  );
}
