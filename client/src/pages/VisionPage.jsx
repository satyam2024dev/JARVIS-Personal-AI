import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Eye,
  FileImage,
  FileText,
  History,
  ImagePlus,
  ListChecks,
  Loader2,
  MessageSquare,
  Monitor,
  Send,
  Sparkles,
  Tag,
  Trash2,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CameraVisionPanel from '../components/CameraVisionPanel';
import DocumentIntelligenceWorkspace from '../components/document/DocumentIntelligenceWorkspace';
import ScreenIntelligencePanel from '../components/ScreenIntelligencePanel';
import {
  analyzeImageApi,
  askVisionFollowUpApi,
  deleteVisionHistoryApi,
  fetchVisionHistoryApi,
  fetchVisionHistoryByIdApi,
} from '../services/visionService';
import { formatDateTime } from '../utils/dateFormatter';

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_IMAGE_SIZE_BYTES = 4 * 1024 * 1024;

const QUICK_PROMPTS = [
  'Explain this error and tell me how to fix it',
  'Describe all visible objects and scene details',
  'Read and transcribe all visible text accurately',
  'Explain this diagram, chart, or UI screenshot',
];

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function VisionPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTabParam = String(searchParams.get('tab') || '').toUpperCase();
  const initialTab = ['IMAGE', 'SCREEN', 'CAMERA', 'DOCUMENT'].includes(rawTabParam)
    ? rawTabParam
    : 'IMAGE';

  const [activeTab, setActiveTabState] = useState(initialTab); // 'IMAGE' (7A) | 'SCREEN' (7B) | 'DOCUMENT' (7C)
  const setActiveTab = (tab) => {
    setActiveTabState(tab);
    setSearchParams({ tab: tab.toLowerCase() }, { replace: true });
  };
  const [historyFilter, setHistoryFilter] = useState('ALL');
  const [selectedFile, setSelectedFile] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [prompt, setPrompt] = useState(QUICK_PROMPTS[0]);
  const [isDragging, setIsDragging] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [activeRecord, setActiveRecord] = useState(null);

  const [followUpText, setFollowUpText] = useState('');
  const [isAskingFollowUp, setIsAskingFollowUp] = useState(false);

  const [history, setHistory] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [copiedText, setCopiedText] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef(null);

  const loadHistory = useCallback(async (sourceFilter = historyFilter) => {
    try {
      const items = await fetchVisionHistoryApi(sourceFilter);
      setHistory(items);
    } catch {
      // Handled gracefully
    } finally {
      setIsLoadingHistory(false);
    }
  }, [historyFilter]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const items = await fetchVisionHistoryApi(historyFilter);
        if (active) setHistory(items);
      } catch (err) {
        if (active) setError(err?.response?.data?.message || 'Unable to load vision history.');
      } finally {
        if (active) setIsLoadingHistory(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [historyFilter]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl && localPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const handleSelectFile = (file) => {
    setError('');
    if (!file) return;

    const mime = String(file.type || '').toLowerCase();
    if (!ACCEPTED_TYPES.has(mime)) {
      setError('Unsupported file format. Please select a JPEG, JPG, PNG, or WEBP image.');
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setError('Image exceeds the 4 MB upload limit. Please select a smaller file.');
      return;
    }

    if (localPreviewUrl && localPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(localPreviewUrl);
    }

    const blobUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setLocalPreviewUrl(blobUrl);
    setActiveRecord(null);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSelectFile(file);
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    if (!selectedFile || isAnalyzing) return;

    setIsAnalyzing(true);
    setUploadProgress(0);
    setError('');
    try {
      const res = await analyzeImageApi({
        file: selectedFile,
        prompt,
        onUploadProgress: (pct) => setUploadProgress(pct),
      });
      setActiveRecord(res.record);
      await loadHistory();
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.message ||
          'Failed to analyze image with Gemini Vision.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAskFollowUp = async (e) => {
    e.preventDefault();
    const trimmed = followUpText.trim();
    if (!trimmed || !activeRecord?.id || isAskingFollowUp) return;

    setIsAskingFollowUp(true);
    setError('');
    try {
      const res = await askVisionFollowUpApi({
        historyId: activeRecord.id,
        question: trimmed,
      });
      setFollowUpText('');
      setActiveRecord((prev) =>
        prev
          ? {
              ...prev,
              exchanges: res.record?.exchanges || prev.exchanges,
            }
          : prev
      );
      await loadHistory();
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to answer follow-up question.');
    } finally {
      setIsAskingFollowUp(false);
    }
  };

  const handleOpenHistoryItem = async (id) => {
    setError('');
    try {
      const detail = await fetchVisionHistoryByIdApi(id);
      if (detail) {
        setSelectedFile(null);
        if (localPreviewUrl && localPreviewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(localPreviewUrl);
          setLocalPreviewUrl('');
        }
        setActiveRecord(detail);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load analysis record.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    try {
      await deleteVisionHistoryApi(confirmDeleteId);
      if (activeRecord?.id === confirmDeleteId) {
        setActiveRecord(null);
      }
      setConfirmDeleteId(null);
      await loadHistory();
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to delete vision record.');
    }
  };

  const copyVisibleText = async () => {
    const text = activeRecord?.analysis?.visibleText;
    if (!text || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1500);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const displayImageSrc = activeRecord?.previewDataUrl || localPreviewUrl;

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-6xl space-y-6 pb-8"
      >
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/12 pb-5">
          <div>
            <div className="font-mono text-[11px] tracking-[0.2em] text-cyan-400 uppercase">
              Multimodal Computer Vision · 7A, 7B, 7C & 7D
            </div>
            <h1 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-bold tracking-wider text-white uppercase sm:text-3xl">
              <Eye className="h-6 w-6 text-cyan-400" />
              <span>Vision Workspace</span>
            </h1>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Analyze uploaded images, screen captures, camera snapshots, or PDF/DOCX/TXT documents cleanly with Gemini Vision.
            </p>
          </div>

          <div className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-slate-900/75 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('IMAGE')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs transition ${
                activeTab === 'IMAGE'
                  ? 'bg-cyan-500/25 font-semibold text-cyan-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span>Image Analysis</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SCREEN')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs transition ${
                activeTab === 'SCREEN'
                  ? 'bg-cyan-500/25 font-semibold text-cyan-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Screen Intelligence</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('CAMERA')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs transition ${
                activeTab === 'CAMERA'
                  ? 'bg-cyan-500/25 font-semibold text-cyan-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Camera Vision</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('DOCUMENT')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs transition ${
                activeTab === 'DOCUMENT'
                  ? 'bg-cyan-500/25 font-semibold text-cyan-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Document Intelligence</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
              {error}
            </span>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeTab === 'DOCUMENT' ? (
          <DocumentIntelligenceWorkspace />
        ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Main Upload + Analysis Area (8 cols) */}
          <div className="space-y-5 lg:col-span-8">
            {activeTab === 'SCREEN' ? (
              <ScreenIntelligencePanel
                onAnalysisComplete={(record) => {
                  setActiveRecord(record);
                  loadHistory(historyFilter);
                }}
              />
            ) : activeTab === 'CAMERA' ? (
              <CameraVisionPanel
                initialCameraMode={searchParams.get('monitor') === 'true' ? 'MONITOR' : 'SNAPSHOT'}
                onAnalysisComplete={(record) => {
                  setActiveRecord(record);
                  loadHistory(historyFilter);
                }}
              />
            ) : (
              /* Drag & Drop Upload Card (7A) */
              <form onSubmit={handleAnalyze} className="glass-panel rounded-2xl border border-cyan-400/20 p-5 space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition ${
                  isDragging
                    ? 'border-cyan-400 bg-cyan-500/12'
                    : 'border-cyan-400/25 bg-slate-950/60 hover:border-cyan-400/50 hover:bg-cyan-500/5'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={(e) => handleSelectFile(e.target.files?.[0])}
                  className="hidden"
                />
                <UploadCloud className="h-8 w-8 text-cyan-400" />
                <p className="mt-2 text-sm font-medium text-white">
                  Drag & drop an image here, or click to browse
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-400">
                  JPEG · JPG · PNG · WEBP (Max 4 MB)
                </p>
              </div>

              {/* Selected or Loaded Image Preview */}
              {displayImageSrc && (
                <div className="overflow-hidden rounded-2xl border border-cyan-400/20 bg-slate-950/80 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px] text-slate-300">
                    <span className="flex items-center gap-1.5 truncate text-cyan-200">
                      <FileImage className="h-3.5 w-3.5 shrink-0" />
                      {selectedFile?.name || activeRecord?.fileName}
                    </span>
                    <span className="text-slate-400">
                      {formatBytes(selectedFile?.size || activeRecord?.fileSizeBytes)} ·{' '}
                      {selectedFile?.type || activeRecord?.mimeType}
                    </span>
                  </div>
                  <img
                    src={displayImageSrc}
                    alt="Uploaded visual preview"
                    className="mx-auto max-h-80 w-auto rounded-xl object-contain"
                  />
                </div>
              )}

              {/* Prompt Input + Quick Presets */}
              <div className="space-y-2.5">
                <label className="block font-mono text-[11px] tracking-wider text-cyan-300 uppercase">
                  Question or Analysis Instruction
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Ask Jarvis anything about this image..."
                    className="min-w-0 flex-1 rounded-xl border border-cyan-400/20 bg-slate-950/85 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!selectedFile || isAnalyzing}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-5 py-2.5 text-xs font-semibold text-cyan-100 shadow-[0_0_20px_rgba(0,229,255,0.16)] transition hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isAnalyzing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Analyzing ({uploadProgress}%)</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Analyze Image</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setPrompt(q)}
                      className="rounded-lg border border-white/10 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-cyan-400/35 hover:text-cyan-200"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </form>
            )}

            {/* Structured Analysis Result + Follow-up Q&A */}
            {activeRecord && (
              <div className="glass-panel space-y-5 rounded-2xl border border-cyan-400/25 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-blue-400/35 bg-blue-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-blue-200 uppercase">
                      {activeRecord.sourceType}
                    </span>
                    <span className="rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 uppercase">
                      {activeRecord.analysis?.category || 'GENERAL'}
                    </span>
                    {activeRecord.analysis?.detectedApplication && (
                      <span className="rounded-full border border-white/15 bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] text-slate-200">
                        App: {activeRecord.analysis.detectedApplication}
                      </span>
                    )}
                    {activeRecord.analysis?.confidence && (
                      <span className="rounded-full border border-white/10 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        Conf: {activeRecord.analysis.confidence}
                      </span>
                    )}
                    <span className="font-mono text-[11px] text-slate-400">
                      {activeRecord.model} · {formatDateTime(activeRecord.createdAt)}
                    </span>
                  </div>
                </div>

                {activeRecord.analysis?.errorsAndWarnings?.length > 0 && (
                  <div className="rounded-xl border border-rose-400/35 bg-rose-500/8 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-rose-300 uppercase">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Detected Errors & Warnings</span>
                    </div>
                    <ul className="list-disc space-y-1 pl-5 font-mono text-xs text-rose-100">
                      {activeRecord.analysis.errorsAndWarnings.map((errLine, idx) => (
                        <li key={idx}>{errLine}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeRecord.analysis?.summary && (
                  <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/8 p-3.5 text-sm font-medium text-cyan-100">
                    {activeRecord.analysis.summary}
                  </div>
                )}

                {activeRecord.analysis?.description &&
                  activeRecord.analysis.description !== activeRecord.analysis.summary && (
                    <div className="rounded-xl border border-white/10 bg-slate-950/65 p-3.5 space-y-1">
                      <div className="font-mono text-[10px] tracking-wider text-cyan-300 uppercase">
                        Scene Description
                      </div>
                      <p className="text-xs leading-relaxed text-slate-200">
                        {activeRecord.analysis.description}
                      </p>
                    </div>
                  )}

                {activeRecord.analysis?.objectsDetected?.length > 0 && (
                  <div>
                    <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-slate-400 uppercase">
                      <Tag className="h-3 w-3 text-cyan-400" />
                      <span>Detected Objects & Elements</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeRecord.analysis.objectsDetected.map((obj, idx) => (
                        <span
                          key={`${obj}-${idx}`}
                          className="rounded-full border border-white/12 bg-slate-900/75 px-2.5 py-0.5 text-xs text-slate-200"
                        >
                          {obj}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {activeRecord.analysis?.visibleText && (
                  <div className="rounded-xl border border-white/10 bg-slate-950/75 p-3.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-mono text-[10px] tracking-wider text-cyan-300 uppercase">
                        Extracted Visible Text
                      </span>
                      <button
                        type="button"
                        onClick={copyVisibleText}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-white/10"
                      >
                        {copiedText ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedText ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="jarvis-scroll max-h-48 overflow-auto whitespace-pre-wrap font-mono text-xs text-slate-200">
                      {activeRecord.analysis.visibleText}
                    </pre>
                  </div>
                )}

                {(activeRecord.analysis?.uiOrTechnicalFindings ||
                  activeRecord.analysis?.suggestedFixes?.length > 0) && (
                  <div className="rounded-xl border border-amber-400/25 bg-amber-500/6 p-4 space-y-2">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-amber-300 uppercase">
                      <Wrench className="h-3.5 w-3.5" />
                      <span>Technical / UI Findings & Suggested Fixes</span>
                    </div>
                    {activeRecord.analysis.uiOrTechnicalFindings && (
                      <p className="text-xs leading-relaxed text-slate-200">
                        {activeRecord.analysis.uiOrTechnicalFindings}
                      </p>
                    )}
                    {activeRecord.analysis.suggestedFixes?.length > 0 && (
                      <ul className="list-disc space-y-1 pl-5 text-xs text-amber-100">
                        {activeRecord.analysis.suggestedFixes.map((fix, i) => (
                          <li key={i}>{fix}</li>
                        ))}
                      </ul>
                    )}
                    {activeRecord.analysis.recommendedNextSteps?.length > 0 && (
                      <div className="mt-2 border-t border-amber-400/15 pt-2">
                        <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] text-cyan-200 uppercase">
                          <ListChecks className="h-3 w-3" />
                          <span>Recommended Next Steps</span>
                        </div>
                        <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-200">
                          {activeRecord.analysis.recommendedNextSteps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                )}

                {/* Uncertainties & Limitations */}
                {activeRecord.analysis?.limitations?.length > 0 && (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-500/8 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-amber-300 uppercase">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Uncertainties & Limitations</span>
                    </div>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-amber-100">
                      {activeRecord.analysis.limitations.map((lim, i) => (
                        <li key={i}>{lim}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Suggested Follow-up Questions */}
                {activeRecord.analysis?.suggestedFollowUps?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] tracking-wider text-slate-400 uppercase">
                      Suggested Follow-Up Questions
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeRecord.analysis.suggestedFollowUps.map((sq, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setFollowUpText(sq)}
                          className="rounded-lg border border-cyan-400/25 bg-slate-950/75 px-2.5 py-1 text-left text-[11px] text-cyan-200 transition hover:border-cyan-400/55 hover:bg-cyan-500/15"
                        >
                          {sq}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Q&A Follow-Up Thread */}
                <div className="border-t border-white/10 pt-4 space-y-3">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] tracking-wider text-cyan-300 uppercase">
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Visual Q&A Thread ({activeRecord.exchanges?.length || 0})</span>
                  </div>

                  <div className="space-y-2.5">
                    {(activeRecord.exchanges || []).map((ex, idx) => (
                      <div
                        key={idx}
                        className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
                          ex.role === 'user'
                            ? 'ml-6 border-cyan-400/30 bg-cyan-500/10 text-cyan-100'
                            : 'mr-4 border-white/10 bg-slate-950/75 text-slate-200'
                        }`}
                      >
                        <div className="mb-1 font-mono text-[9px] text-slate-400 uppercase">
                          {ex.role === 'user' ? 'You' : 'Jarvis Vision'}
                        </div>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{ex.content}</ReactMarkdown>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleAskFollowUp} className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={followUpText}
                      onChange={(e) => setFollowUpText(e.target.value)}
                      placeholder="Ask a follow-up question about this image..."
                      className="min-w-0 flex-1 rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isAskingFollowUp || !followUpText.trim()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-cyan-400/45 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-45"
                    >
                      {isAskingFollowUp ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>Ask</span>
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Visual Analysis History (4 cols) */}
          <div className="lg:col-span-4">
            <div className="glass-panel rounded-2xl border border-cyan-400/15 p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-sm font-semibold tracking-wider text-white uppercase">
                  <History className="h-4 w-4 text-cyan-400" />
                  <span>Analysis History</span>
                </div>
                <select
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-200 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="ALL">ALL</option>
                  <option value="IMAGE_UPLOAD">IMAGES</option>
                  <option value="SCREEN">SCREEN</option>
                  <option value="CAMERA">CAMERA</option>
                </select>
              </div>

              {isLoadingHistory ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                </div>
              ) : history.length === 0 ? (
                <div className="py-10 text-center">
                  <ImagePlus className="mx-auto h-7 w-7 text-slate-600" />
                  <p className="mt-2 text-xs text-slate-500">
                    No analyzed images yet. Upload a screenshot or image to begin.
                  </p>
                </div>
              ) : (
                <div className="jarvis-scroll max-h-[580px] space-y-2 overflow-y-auto pr-1">
                  {history.map((item) => {
                    const isSelected = activeRecord?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition ${
                          isSelected
                            ? 'border-cyan-400/55 bg-cyan-500/14'
                            : 'border-white/8 bg-slate-950/60 hover:border-cyan-400/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenHistoryItem(item.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="rounded border border-blue-400/25 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[9px] text-blue-200">
                              {item.sourceType === 'SCREEN'
                                ? 'SCREEN'
                                : item.sourceType === 'CAMERA'
                                  ? 'CAMERA'
                                  : 'IMAGE'}
                            </span>
                            <span className="rounded border border-cyan-400/25 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] text-cyan-200">
                              {item.analysis?.category || 'GENERAL'}
                            </span>
                            <span className="truncate font-mono text-[10px] text-slate-400">
                              {item.fileName}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs font-medium text-slate-100">
                            {item.prompt}
                          </p>
                          <div className="mt-1 font-mono text-[10px] text-slate-500">
                            {formatDateTime(item.createdAt)} · {item.exchangeCount} msgs
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label="Delete history item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </motion.div>

      {/* Delete Confirmation Dialog */}
      <AnimatePresence>
        {confirmDeleteId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
          >
            <div className="glass-panel w-full max-w-sm rounded-2xl border border-rose-400/40 p-6">
              <h3 className="font-display text-base font-bold text-white uppercase">
                Delete Vision Record?
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                This removes the image analysis and follow-up conversation permanently.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded-xl border border-white/15 px-4 py-2 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="rounded-xl border border-rose-400/50 bg-rose-500/25 px-4 py-2 text-xs font-semibold text-rose-100"
                >
                  Delete
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
