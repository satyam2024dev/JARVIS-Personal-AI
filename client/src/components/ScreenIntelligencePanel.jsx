import {
  AlertCircle,
  Camera,
  CheckSquare,
  Loader2,
  Monitor,
  MonitorOff,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  analyzeScreenApi,
  isScreenCaptureSupported,
  mapDisplayMediaError,
} from '../services/visionService';

const SCREEN_PROMPTS = [
  'Analyze my screen and explain what is wrong',
  'Explain this VS Code editor screenshot and any visible errors',
  'Read and troubleshoot this terminal error step by step',
  'Explain the visible UI elements and architecture diagram',
];

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export default function ScreenIntelligencePanel({ onAnalysisComplete }) {
  const supported = isScreenCaptureSupported();

  const [captureState, setCaptureState] = useState(supported ? 'IDLE' : 'UNSUPPORTED');
  const [sourceInfo, setSourceInfo] = useState('');
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState('');
  const [confirmUpload, setConfirmUpload] = useState(false);

  const [prompt, setPrompt] = useState(SCREEN_PROMPTS[0]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopActiveStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearCapturedPreview = useCallback(() => {
    setCapturedBlob(null);
    setConfirmUpload(false);
    setCapturedPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev);
      }
      return '';
    });
  }, []);

  useEffect(() => {
    return () => {
      stopActiveStream();
    };
  }, [stopActiveStream]);

  useEffect(() => {
    return () => {
      if (capturedPreviewUrl && capturedPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(capturedPreviewUrl);
      }
    };
  }, [capturedPreviewUrl]);

  const handleStartCapture = async () => {
    if (!isScreenCaptureSupported()) {
      setCaptureState('UNSUPPORTED');
      setError('Your browser does not support navigator.mediaDevices.getDisplayMedia.');
      return;
    }

    setError('');
    stopActiveStream();
    clearCapturedPreview();

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' },
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        for (const t of stream.getTracks()) t.stop();
        setError('Selected capture source contained no video track.');
        setCaptureState('IDLE');
        return;
      }

      const settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
      const surfaceLabel = settings.displaySurface
        ? `Source type: ${settings.displaySurface}`
        : 'Browser screen stream active (local preview only)';

      videoTrack.onended = () => {
        stopActiveStream();
        setSourceInfo('');
        setCaptureState((prev) => (prev === 'STREAMING' ? 'IDLE' : prev));
      };

      streamRef.current = stream;
      setSourceInfo(surfaceLabel);
      setCaptureState('STREAMING');

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      stopActiveStream();
      setSourceInfo('');
      setCaptureState('IDLE');
      setError(mapDisplayMediaError(err));
    }
  };

  const handleStopCapture = () => {
    stopActiveStream();
    setSourceInfo('');
    setCaptureState(capturedBlob ? 'CAPTURED' : 'IDLE');
  };

  const handleCaptureScreenshot = async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('Unable to create 2D canvas context for screenshot capture.');
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);

    const toBlobAsync = (type, quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, type, quality));

    let blob = await toBlobAsync('image/png');
    if (blob && blob.size > MAX_UPLOAD_BYTES) {
      blob = await toBlobAsync('image/jpeg', 0.88);
    }

    if (!blob || blob.size === 0) {
      setError('Failed to encode captured screenshot frame.');
      return;
    }

    if (blob.size > MAX_UPLOAD_BYTES) {
      setError('Captured screenshot exceeds the 4 MB upload limit. Try capturing a smaller window.');
      return;
    }

    // Stop live screen tracks immediately once the still screenshot is captured
    stopActiveStream();
    setSourceInfo('');

    clearCapturedPreview();
    const previewUrl = URL.createObjectURL(blob);
    setCapturedBlob(blob);
    setCapturedPreviewUrl(previewUrl);
    setConfirmUpload(false);
    setCaptureState('CAPTURED');
  };

  const handleRetake = async () => {
    clearCapturedPreview();
    await handleStartCapture();
  };

  const handleAnalyzeScreenshot = async (e) => {
    e.preventDefault();
    if (!capturedBlob || !confirmUpload || isAnalyzing) return;

    setIsAnalyzing(true);
    setUploadProgress(0);
    setError('');
    try {
      const ext = capturedBlob.type === 'image/jpeg' ? 'jpg' : 'png';
      const file = new File([capturedBlob], `screen-capture-${Date.now()}.${ext}`, {
        type: capturedBlob.type || 'image/png',
      });
      const res = await analyzeScreenApi({
        file,
        prompt,
        onUploadProgress: (pct) => setUploadProgress(pct),
      });
      onAnalysisComplete?.(res.record);
      setConfirmUpload(false);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.message ||
          'Unable to analyze screenshot with Gemini Vision.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="glass-panel space-y-4 rounded-2xl border border-cyan-400/25 p-5">
      {/* Status & Controls Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-cyan-300 uppercase">
            <Monitor className="h-4 w-4" />
            <span>Screen Capture Control</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            User-initiated only. Live stream stays local and stops immediately when captured or cancelled.
          </p>
        </div>

        <span
          className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
            captureState === 'STREAMING'
              ? 'border-rose-400/45 bg-rose-500/20 text-rose-200'
              : captureState === 'CAPTURED'
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                : captureState === 'UNSUPPORTED'
                  ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                  : 'border-white/15 bg-slate-900 text-slate-300'
          }`}
        >
          {captureState}
        </span>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-100">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
            {error}
          </span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!supported ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/8 px-5 py-8 text-center">
          <MonitorOff className="h-8 w-8 text-amber-300" />
          <p className="mt-2 text-sm font-medium text-amber-100">
            Screen Capture Unavailable
          </p>
          <p className="mt-1 max-w-md text-xs text-amber-200/80">
            This browser or non-HTTPS context does not support <code>getDisplayMedia</code>. Try desktop Chrome or Edge on <code>localhost</code>, or upload screenshots via the Image Analysis tab.
          </p>
        </div>
      ) : (
        <>
          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            {captureState !== 'STREAMING' ? (
              <button
                type="button"
                onClick={handleStartCapture}
                className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2.5 text-xs font-semibold text-cyan-100 shadow-[0_0_16px_rgba(0,229,255,0.16)] transition hover:bg-cyan-500/30"
              >
                <Monitor className="h-4 w-4" />
                <span>Start Screen Capture</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCaptureScreenshot}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                >
                  <Camera className="h-4 w-4" />
                  <span>Capture Screenshot</span>
                </button>
                <button
                  type="button"
                  onClick={handleStopCapture}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-400/45 bg-rose-500/18 px-3.5 py-2.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/28"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop Capture</span>
                </button>
              </>
            )}

            {capturedBlob && (
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/70 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/35 hover:text-cyan-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retake Screenshot</span>
              </button>
            )}
          </div>

          {/* Live Video Preview (when streaming) */}
          <div className={captureState === 'STREAMING' ? 'block' : 'hidden'}>
            <div className="overflow-hidden rounded-2xl border border-rose-400/35 bg-black/80 p-2">
              <div className="mb-1.5 flex items-center justify-between px-2 font-mono text-[10px] text-rose-200">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                  LIVE LOCAL PREVIEW (NOT UPLOADED)
                </span>
                <span>{sourceInfo}</span>
              </div>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="mx-auto max-h-72 w-full rounded-xl object-contain"
              />
            </div>
          </div>

          {/* Captured Still Preview & Confirmation Form */}
          {capturedPreviewUrl && (
            <form onSubmit={handleAnalyzeScreenshot} className="space-y-3.5">
              <div className="overflow-hidden rounded-2xl border border-cyan-400/25 bg-slate-950/85 p-3">
                <div className="mb-2 flex items-center justify-between px-1 font-mono text-[11px] text-cyan-200">
                  <span>Captured Screenshot Ready for Review</span>
                  <span className="text-slate-400">
                    {Math.round((capturedBlob?.size || 0) / 1024)} KB · {capturedBlob?.type}
                  </span>
                </div>
                <img
                  src={capturedPreviewUrl}
                  alt="Captured screen preview"
                  className="mx-auto max-h-80 w-auto rounded-xl object-contain"
                />
              </div>

              <div className="space-y-2">
                <label className="block font-mono text-[11px] tracking-wider text-cyan-300 uppercase">
                  Question for Jarvis Screen Intelligence
                </label>
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask about errors, code, UI elements, or architecture on screen..."
                  className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {SCREEN_PROMPTS.map((q) => (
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

              {/* Explicit Confirmation Gate */}
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-cyan-400/25 bg-cyan-500/8 px-3.5 py-3 text-xs text-cyan-100">
                <input
                  type="checkbox"
                  checked={confirmUpload}
                  onChange={(e) => setConfirmUpload(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-cyan-400"
                />
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-300" />
                  <span>
                    I have reviewed this captured screenshot and confirm sending it to Jarvis for Gemini Vision analysis.
                  </span>
                </span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!confirmUpload || isAnalyzing}
                  className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-5 py-2.5 text-xs font-semibold text-cyan-100 shadow-[0_0_20px_rgba(0,229,255,0.16)] transition hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Analyzing Screenshot ({uploadProgress}%)</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>Analyze Screenshot</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {captureState === 'IDLE' && !capturedPreviewUrl && (
            <div className="flex items-center gap-2.5 rounded-xl border border-white/8 bg-slate-950/55 px-4 py-3 text-xs text-slate-400">
              <CheckSquare className="h-4 w-4 shrink-0 text-cyan-400/70" />
              <span>
                Click <strong>Start Screen Capture</strong> to pick a screen, app window, or browser tab cleanly via your browser prompt.
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
