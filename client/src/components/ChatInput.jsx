import {
  AlertCircle,
  ArrowUp,
  Camera,
  Eye,
  FileText,
  ImagePlus,
  Layers,
  Loader2,
  Mic,
  MicOff,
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
    return {
      status: 'NO_RECENT_FRAME',
      label: 'No Recent Frame',
      tone: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
    };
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
    return {
      status: 'EXPIRED',
      label: 'Expired',
      tone: 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]',
    };
  }
  const isStale = ageMs === null || ageMs > 300000;
  return isStale
    ? {
        status: 'STALE',
        label: `Stale (${obsList.length} obs)`,
        tone: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
      }
    : {
        status: 'RECENT',
        label: `Recent (${obsList.length} obs)`,
        tone: 'border-[#10A37F]/40 bg-[#10A37F]/12 text-[#10A37F]',
      };
}

function computeRetainedCameraStatus(camSession, nowMs) {
  if (!camSession) return null;
  if (camSession.isExpired || camSession.freshnessStatus === 'EXPIRED') {
    return {
      status: 'EXPIRED',
      label: 'Expired',
      tone: 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]',
    };
  }
  if (camSession.freshnessStatus === 'NO_RECENT_FRAME' || (camSession.observationCount || 0) === 0) {
    return {
      status: 'NO_RECENT_FRAME',
      label: 'No Recent Frame',
      tone: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
    };
  }
  const ts = camSession.lastObservationAt ? Date.parse(camSession.lastObservationAt) : NaN;
  const ageMs = Number.isFinite(ts) ? Math.max(0, nowMs - ts) : null;
  if (ageMs !== null && ageMs > 900000) {
    return {
      status: 'EXPIRED',
      label: 'Expired',
      tone: 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]',
    };
  }
  const isStale = Boolean(camSession.isStale) || ageMs === null || ageMs > 300000;
  const count =
    camSession.observationCount ||
    (Array.isArray(camSession.observations) ? camSession.observations.length : 1);
  return isStale
    ? {
        status: 'STALE',
        label: `Stale (${count} obs)`,
        tone: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
      }
    : {
        status: 'RECENT',
        label: `Recent (${count} obs)`,
        tone: 'border-[#10A37F]/40 bg-[#10A37F]/12 text-[#10A37F]',
      };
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
    !chatMultimodalDraft?.visionRecord?.id &&
    retainedConversationContext?.visionRecord?.visionHistoryId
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
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [chatInput]);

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
    <div className="shrink-0 bg-[#171717] px-3 pt-2 pb-3 sm:px-6 sm:pb-5">
      <div className="mx-auto max-w-[850px]">
        {voiceVisionNotice && (
          <div
            role="status"
            className="mb-2 flex items-start justify-between gap-3 rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-2 text-xs text-[#F5F5F5]"
          >
            <span>{voiceVisionNotice}</span>
            <button
              type="button"
              onClick={clearVoiceVisionNotice}
              aria-label="Dismiss camera voice status"
              className="text-[#A3A3A3] hover:text-[#F5F5F5]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {voiceError && (
          <div
            role="alert"
            className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div>{voiceError}</div>
                {voicePermissionDenied && (
                  <div className="mt-1 text-[11px] text-[#A3A3A3]">
                    Microphone audio remains strictly in your browser and is never sent to the server.
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={clearVoiceError}
              className="rounded p-0.5 hover:bg-[#EF4444]/20"
              aria-label="Dismiss voice notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {isListening && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-[#1E1E1E] px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-sky-400" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-sky-300">
                  Listening ({settings.recognitionLang || 'en-IN'})
                  {settings.autoSubmitVoice ? ' · Auto-send on' : ' · Draft mode'}
                </div>
                <div className="truncate text-xs text-[#F5F5F5]">
                  {liveTranscript || 'Speak clearly into your microphone...'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <VoiceVisualizer status={status} compact />
              <button
                type="button"
                onClick={stopListening}
                className="rounded-lg border border-[#303030] bg-[#262626] px-2.5 py-1 text-[11px] font-medium text-[#F5F5F5] hover:border-sky-400/50"
              >
                Stop Mic
              </button>
            </div>
          </div>
        )}

        {isSpeakingAudio && !isListening && (
          <div className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-[#10A37F]/35 bg-[#1E1E1E] px-3.5 py-2">
            <div className="flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-[#10A37F]" />
              <span className="text-xs font-medium text-[#F5F5F5]">
                {settings.assistantName} is speaking...
              </span>
            </div>
            <div className="flex items-center gap-2">
              <VoiceVisualizer status={ASSISTANT_STATES.SPEAKING} compact />
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1 rounded-lg border border-[#303030] bg-[#262626] px-2.5 py-1 text-[11px] font-medium text-[#F5F5F5] hover:border-[#F59E0B]"
              >
                <VolumeX className="h-3 w-3 text-[#F59E0B]" />
                Stop Speaking
              </button>
            </div>
          </div>
        )}

        {attachmentError && (
          <div
            role="alert"
            className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2 text-xs text-[#EF4444]"
          >
            <span>{attachmentError}</span>
            <button
              type="button"
              onClick={() => setAttachmentError('')}
              aria-label="Dismiss attachment error"
            >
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
              <div className="inline-flex items-center gap-2 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1 text-xs text-[#F5F5F5]">
                {chatMultimodalDraft.image.previewUrl ? (
                  <img
                    src={chatMultimodalDraft.image.previewUrl}
                    alt={chatMultimodalDraft.image.label}
                    className="h-5 w-5 rounded object-cover"
                  />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-[#10A37F]" />
                )}
                <span className="max-w-[160px] truncate">{chatMultimodalDraft.image.label}</span>
                <span className="rounded bg-[#10A37F]/15 px-1.5 py-0.5 font-mono text-[9px] text-[#10A37F]">
                  FRESH
                </span>
                <button
                  type="button"
                  onClick={removeChatImage}
                  aria-label="Remove attached image"
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedImg && (
              <div
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                  retainedImgExpired
                    ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                    : 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3]'
                }`}
              >
                <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[160px] truncate">{retainedImg.label}</span>
                <span className="rounded bg-[#262626] px-1.5 py-0.5 font-mono text-[9px] uppercase">
                  {retainedImgExpired ? 'EXPIRED' : 'RETAINED'}
                </span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('IMAGE')}
                  aria-label="Remove retained image context"
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {chatMultimodalDraft.document?.id && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1 text-xs text-[#F5F5F5]">
                <FileText className="h-3.5 w-3.5 text-[#10A37F]" />
                <span className="max-w-[180px] truncate">{chatMultimodalDraft.document.label}</span>
                <span className="font-mono text-[10px] text-[#737373]">
                  {chatMultimodalDraft.document.fileType} · {chatMultimodalDraft.document.pageCount}p
                </span>
                <button
                  type="button"
                  onClick={removeChatDocument}
                  aria-label="Remove attached document"
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedDoc && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1 text-xs text-[#A3A3A3]">
                <FileText className="h-3.5 w-3.5 shrink-0 text-[#10A37F]" />
                <span className="max-w-[180px] truncate text-[#F5F5F5]">{retainedDoc.label}</span>
                <span className="rounded bg-[#262626] px-1.5 py-0.5 font-mono text-[9px] text-[#A3A3A3] uppercase">
                  RETAINED
                </span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('DOCUMENT')}
                  aria-label="Remove retained document context"
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {chatMultimodalDraft.visionRecord?.id && (
              <div className="inline-flex items-center gap-2 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1 text-xs text-[#F5F5F5]">
                <Eye className="h-3.5 w-3.5 text-[#10A37F]" />
                <span className="max-w-[170px] truncate">
                  {chatMultimodalDraft.visionRecord.label}
                </span>
                <button
                  type="button"
                  onClick={removeChatVisionRecord}
                  aria-label="Remove vision reference"
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {retainedVision && (
              <div
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                  retainedVisionExpired
                    ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                    : 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3]'
                }`}
              >
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[170px] truncate">{retainedVision.label}</span>
                <span className="rounded bg-[#262626] px-1.5 py-0.5 font-mono text-[9px] uppercase">
                  {retainedVisionExpired ? 'EXPIRED' : 'RETAINED'}
                </span>
                <button
                  type="button"
                  onClick={() => void removeRetainedContext('VISION')}
                  aria-label="Remove retained vision context"
                  className="text-[#737373] hover:text-[#F5F5F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {chatMultimodalDraft.includeCameraContext && (
              <div
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${cameraBadge.tone}`}
              >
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
              <div
                className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${retainedCamBadge.tone}`}
              >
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
              className="inline-flex items-center gap-1 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1 text-[11px] font-medium text-[#A3A3A3] transition hover:border-[#EF4444]/40 hover:text-[#EF4444]"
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
            className="mb-2.5 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-3.5 shadow-xl"
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#303030] pb-2">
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
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      contextTab === tab.id
                        ? 'bg-[#262626] text-[#10A37F] border border-[#303030]'
                        : 'text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]'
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
                className="text-[#A3A3A3] hover:text-[#F5F5F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {contextTab === 'DOCUMENTS' && (
              <div className="jarvis-scroll max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {contextLoading ? (
                  <div className="flex items-center gap-2 py-3 text-xs text-[#A3A3A3]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#10A37F]" />
                    Loading your uploaded documents...
                  </div>
                ) : contextDocs.length === 0 ? (
                  <p className="py-2 text-xs text-[#737373]">
                    No uploaded documents yet. Upload PDF, DOCX, or TXT files in Documents.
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
                            ? 'border-[#10A37F] bg-[#262626] text-[#F5F5F5]'
                            : 'border-[#303030] bg-[#171717] text-[#F5F5F5] hover:border-[#404040] hover:bg-[#262626]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#10A37F]" />
                          <span className="truncate">{doc.fileName}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#737373]">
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
                  <div className="flex items-center gap-2 py-3 text-xs text-[#A3A3A3]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#10A37F]" />
                    Loading saved vision analyses...
                  </div>
                ) : contextVision.length === 0 ? (
                  <p className="py-2 text-xs text-[#737373]">
                    No saved vision analyses yet. Analyze an image or screen capture in Vision first.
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
                            ? 'border-[#10A37F] bg-[#262626] text-[#F5F5F5]'
                            : 'border-[#303030] bg-[#171717] text-[#F5F5F5] hover:border-[#404040] hover:bg-[#262626]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Eye className="h-3.5 w-3.5 shrink-0 text-[#10A37F]" />
                          <span className="truncate">{item.fileName}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#737373]">
                          {item.sourceType}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {contextTab === 'CAMERA' && (
              <div className="space-y-2.5 text-xs text-[#A3A3A3]">
                <p>
                  Include bounded text summaries from your current camera monitoring session ({cameraBadge.label}). Raw frames are never stored.
                </p>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#303030] bg-[#171717] px-3 py-2">
                  <span className="font-mono text-[11px] text-[#F5F5F5]">{cameraBadge.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      toggleChatCameraContext();
                      setContextMenuOpen(false);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      chatMultimodalDraft.includeCameraContext
                        ? 'border border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]'
                        : 'bg-[#10A37F] text-white hover:bg-[#0E8F70]'
                    }`}
                  >
                    {chatMultimodalDraft.includeCameraContext
                      ? 'Detach Camera Context'
                      : 'Attach Camera Context'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Floating Midnight Graphite Composer */}
        <form
          onSubmit={handleSubmit}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const droppedFile = e.dataTransfer?.files?.[0];
            if (droppedFile) handleImageFileSelect(droppedFile);
          }}
          className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-2.5 shadow-lg transition focus-within:border-[#404040]"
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

          <div className="flex min-w-0 items-end gap-2">
            <div className="flex shrink-0 items-center gap-1 pb-0.5">
              {/* Image Attachment */}
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A3A3A3] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
                aria-label="Attach image to chat"
                title="Attach JPEG, PNG, or WEBP image (max 4 MB)"
              >
                <ImagePlus className="h-4 w-4" />
              </button>

              {/* Document / Vision / Camera Context Picker */}
              <button
                type="button"
                onClick={() => void handleToggleContextMenu()}
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition ${
                  contextMenuOpen ||
                  chatMultimodalDraft.document?.id ||
                  chatMultimodalDraft.visionRecord?.id ||
                  chatMultimodalDraft.includeCameraContext
                    ? 'bg-[#262626] text-[#10A37F]'
                    : 'text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]'
                }`}
                aria-label="Attach document, vision, or camera context"
                title="Attach document, saved vision analysis, or camera scene context"
              >
                <Layers className="h-4 w-4" />
              </button>
            </div>

            {/* Multiline Textarea */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Transmit command to ${settings.assistantName}...`}
              className="jarvis-scroll max-h-[160px] min-h-[38px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2 text-[15px] text-[#F5F5F5] placeholder:text-[#737373] focus:outline-none"
            />

            <div className="flex shrink-0 items-center gap-1.5 pb-0.5">
              {/* Voice Input Toggle */}
              <button
                type="button"
                onClick={toggleListening}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                  isListening
                    ? 'border-sky-400/60 bg-sky-500/15 text-sky-300'
                    : !speechRecognitionSupported
                      ? 'border-transparent text-[#737373] hover:bg-[#262626]'
                      : 'border-transparent text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]'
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

              {isSpeakingAudio && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#303030] bg-[#262626] px-2.5 text-xs font-medium text-[#F59E0B] transition hover:border-[#F59E0B]/50"
                  aria-label="Stop speaking"
                  title="Stop spoken response"
                >
                  <VolumeX className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Mute</span>
                </button>
              )}

              {(isThinking || isListening) && (
                <button
                  type="button"
                  onClick={isListening ? stopListening : stopResponse}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#303030] bg-[#262626] px-2.5 text-xs font-medium text-[#F5F5F5] transition hover:border-[#EF4444]/50 hover:text-[#EF4444]"
                  aria-label={isListening ? 'Stop listening' : 'Stop response'}
                  title={isListening ? 'Stop listening' : 'Stop generation'}
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span className="hidden sm:inline">Stop</span>
                </button>
              )}

              {/* Send Button */}
              <button
                type="submit"
                disabled={(!chatInput.trim() && !hasMultimodalAttachments) || isThinking}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#10A37F] text-white transition hover:bg-[#0E8F70] disabled:cursor-not-allowed disabled:bg-[#262626] disabled:text-[#737373]"
                aria-label="Send message"
                title="Send message"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </form>

        <div className="mt-2 flex items-center justify-between px-1 text-[11px] text-[#737373]">
          <span>Enter to send · Shift + Enter for new line</span>
          <span className="hidden sm:inline">
            {settings.voiceResponsesEnabled ? 'Voice output on' : 'Voice output muted'} ·{' '}
            {settings.recognitionLang || 'en-IN'}
          </span>
        </div>
      </div>
    </div>
  );
}
