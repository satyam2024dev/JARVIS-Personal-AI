import {
  Activity,
  AlertCircle,
  Camera,
  CheckSquare,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  analyzeCameraApi,
  isCameraSupported,
  mapCameraMediaError,
} from '../services/visionService';
import CameraMonitoringView from './CameraMonitoringView';

const CAMERA_PROMPTS = [
  'Describe the scene, visible objects, readable text, and any visual uncertainties',
  'Read and transcribe all visible labels or text accurately',
  'Inspect the objects on my desk or workspace and list key visual details',
  'Explain this whiteboard sketch, diagram, or physical document snapshot',
];

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_CAPTURE_DIMENSION = 1600;
const MIN_CAPTURE_DIMENSION = 16;

export default function CameraVisionPanel({ onAnalysisComplete, monitorConfig = null, initialCameraMode = 'SNAPSHOT' }) {
  const supported = isCameraSupported();
  const [cameraMode, setCameraMode] = useState(initialCameraMode === 'MONITOR' ? 'MONITOR' : 'SNAPSHOT'); // 'SNAPSHOT' (7D-A) | 'MONITOR' (7D-B)

  const [cameraState, setCameraState] = useState(supported ? 'IDLE' : 'UNSUPPORTED');
  const [deviceInfo, setDeviceInfo] = useState('');
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState('');
  const [capturedDims, setCapturedDims] = useState(null);
  const [confirmUpload, setConfirmUpload] = useState(false);

  const [prompt, setPrompt] = useState(CAMERA_PROMPTS[0]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const uploadAbortRef = useRef(null);

  const stopCameraTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop errors cleanly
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
    setCapturedDims(null);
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
      stopCameraTracks();
      uploadAbortRef.current?.abort();
    };
  }, [stopCameraTracks]);

  useEffect(() => {
    return () => {
      if (capturedPreviewUrl && capturedPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(capturedPreviewUrl);
      }
    };
  }, [capturedPreviewUrl]);

  const handleStartCamera = async () => {
    if (!isCameraSupported()) {
      setCameraState('UNSUPPORTED');
      setError('This browser does not support navigator.mediaDevices.getUserMedia.');
      return;
    }

    setError('');
    stopCameraTracks();
    clearCapturedPreview();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        for (const t of stream.getTracks()) t.stop();
        setCameraState('IDLE');
        setError('Selected camera stream contained no active video track.');
        return;
      }

      const settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
      const resLabel =
        settings.width && settings.height
          ? `${settings.width}×${settings.height} · Local preview only`
          : 'Camera feed active (local preview only)';

      videoTrack.onended = () => {
        stopCameraTracks();
        setDeviceInfo('');
        setCameraState((prev) => (prev === 'STREAMING' ? 'IDLE' : prev));
      };

      streamRef.current = stream;
      setDeviceInfo(resLabel);
      setCameraState('STREAMING');

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      stopCameraTracks();
      setDeviceInfo('');
      setCameraState('IDLE');
      setError(mapCameraMediaError(err));
    }
  };

  const handleStopCamera = () => {
    stopCameraTracks();
    setDeviceInfo('');
    setCameraState(capturedBlob ? 'CAPTURED' : 'IDLE');
  };

  const handleCaptureSnapshot = async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;

    const rawW = Number(video.videoWidth) || 0;
    const rawH = Number(video.videoHeight) || 0;
    if (rawW < MIN_CAPTURE_DIMENSION || rawH < MIN_CAPTURE_DIMENSION) {
      setError('Camera video dimensions are not ready yet. Wait a moment and capture again.');
      return;
    }

    // Safely scale down overly large camera frames while keeping aspect ratio intact
    const scaleRatio = Math.min(1, MAX_CAPTURE_DIMENSION / Math.max(rawW, rawH));
    const targetW = Math.max(MIN_CAPTURE_DIMENSION, Math.round(rawW * scaleRatio));
    const targetH = Math.max(MIN_CAPTURE_DIMENSION, Math.round(rawH * scaleRatio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('Unable to create 2D canvas context for snapshot capture.');
      return;
    }

    ctx.drawImage(video, 0, 0, targetW, targetH);

    const toBlobAsync = (type, quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, type, quality));

    let blob = await toBlobAsync('image/jpeg', 0.9);
    if (blob && blob.size > MAX_UPLOAD_BYTES) {
      blob = await toBlobAsync('image/jpeg', 0.72);
    }
    if (!blob) {
      blob = await toBlobAsync('image/png');
    }

    if (!blob || blob.size <= 0) {
      setError('Failed to encode captured camera snapshot.');
      return;
    }

    if (blob.size > MAX_UPLOAD_BYTES) {
      setError('Captured snapshot exceeds the 4 MB upload limit. Please try a lower camera resolution.');
      return;
    }

    // Stop all camera tracks immediately once the single snapshot frame is captured
    stopCameraTracks();
    setDeviceInfo('');

    clearCapturedPreview();
    const previewUrl = URL.createObjectURL(blob);
    setCapturedBlob(blob);
    setCapturedDims({ width: targetW, height: targetH });
    setCapturedPreviewUrl(previewUrl);
    setConfirmUpload(false);
    setCameraState('CAPTURED');
  };

  const handleRetake = async () => {
    clearCapturedPreview();
    await handleStartCamera();
  };

  const handleAnalyzeSnapshot = async (e) => {
    e.preventDefault();
    if (!capturedBlob || !confirmUpload || isAnalyzing) return;

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setIsAnalyzing(true);
    setUploadProgress(0);
    setError('');

    try {
      const ext = capturedBlob.type === 'image/png' ? 'png' : 'jpg';
      const file = new File([capturedBlob], `camera-snapshot-${Date.now()}.${ext}`, {
        type: capturedBlob.type || 'image/jpeg',
      });
      const res = await analyzeCameraApi({
        file,
        prompt,
        signal: controller.signal,
        onUploadProgress: (pct) => setUploadProgress(pct),
      });
      onAnalysisComplete?.(res.record);
      setConfirmUpload(false);
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') {
        setError(
          err?.response?.data?.message ||
            err?.message ||
            'Unable to analyze camera snapshot with Gemini Vision.'
        );
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5">
      {/* Mode Switcher: Single Snapshot (7D-A) vs Controlled Monitoring (7D-B) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303030] pb-3">
        <div className="flex rounded-xl border border-[#303030] bg-[#171717] p-1">
          <button
            type="button"
            onClick={() => {
              setCameraMode('SNAPSHOT');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-mono text-[11px] transition ${
              cameraMode === 'SNAPSHOT'
                ? 'bg-[#262626] font-semibold text-[#10A37F]'
                : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Single Snapshot</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopCameraTracks();
              setDeviceInfo('');
              setCameraState(capturedBlob ? 'CAPTURED' : supported ? 'IDLE' : 'UNSUPPORTED');
              setCameraMode('MONITOR');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-mono text-[11px] transition ${
              cameraMode === 'MONITOR'
                ? 'bg-[#262626] font-semibold text-[#10A37F]'
                : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Controlled Monitoring</span>
          </button>
        </div>
      </div>

      {cameraMode === 'MONITOR' ? (
        <CameraMonitoringView
          monitorConfig={
            monitorConfig ||
            (typeof window !== 'undefined' ? window.__JARVIS_CAMERA_MONITOR_CONFIG__ : undefined)
          }
        />
      ) : (
      <>
      {/* Camera Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#303030] pb-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#10A37F] uppercase">
            <Video className="h-4 w-4" />
            <span>Camera Snapshot Control</span>
          </div>
          <p className="mt-0.5 text-xs text-[#A3A3A3]">
            Explicit user permission only. No continuous recording or upload before your confirmation.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
            cameraState === 'STREAMING'
              ? 'border-[#EF4444]/50 bg-[#EF4444]/15 text-red-100'
              : cameraState === 'CAPTURED'
                ? 'border-[#10A37F]/45 bg-[#10A37F]/15 text-[#10A37F]'
                : cameraState === 'UNSUPPORTED'
                  ? 'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-amber-200'
                  : 'border-[#303030] bg-[#262626] text-[#A3A3A3]'
          }`}
        >
          {cameraState === 'STREAMING' && (
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#EF4444]" />
          )}
          <span>{cameraState === 'STREAMING' ? 'CAMERA ACTIVE' : cameraState}</span>
        </span>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-red-100">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>{error}</span>
          </span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss camera error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!supported ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/8 px-5 py-8 text-center">
          <VideoOff className="h-8 w-8 text-[#F59E0B]" />
          <p className="mt-2 text-sm font-medium text-amber-100">Camera API Unavailable</p>
          <p className="mt-1 max-w-md text-xs text-amber-200/80">
            This browser or non-HTTPS context does not expose <code>navigator.mediaDevices.getUserMedia</code>. Open in Chrome or Edge on <code>localhost</code>/HTTPS, or upload a photo via Image Analysis.
          </p>
        </div>
      ) : (
        <>
          {/* Camera Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {cameraState !== 'STREAMING' ? (
              <button
                type="button"
                onClick={handleStartCamera}
                className="inline-flex items-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
              >
                <Video className="h-4 w-4" />
                <span>Start Camera</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCaptureSnapshot}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
                >
                  <Camera className="h-4 w-4" />
                  <span>Capture Snapshot</span>
                </button>
                <button
                  type="button"
                  onClick={handleStopCamera}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#EF4444]/45 bg-[#EF4444]/15 px-3.5 py-2.5 text-xs font-medium text-red-100 transition hover:bg-[#EF4444]/25"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop Camera</span>
                </button>
              </>
            )}

            {capturedBlob && (
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#262626] px-3.5 py-2.5 text-xs font-medium text-[#F5F5F5] transition hover:bg-[#303030]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retake Snapshot</span>
              </button>
            )}
          </div>

          {/* Local Live Camera Preview */}
          <div className={cameraState === 'STREAMING' ? 'block' : 'hidden'}>
            <div className="overflow-hidden rounded-2xl border border-[#EF4444]/40 bg-black/80 p-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-2 font-mono text-[10px] text-red-200">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#EF4444]" />
                  LIVE LOCAL CAMERA PREVIEW (NOT UPLOADED)
                </span>
                <span>{deviceInfo}</span>
              </div>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Live local camera preview"
                className="mx-auto max-h-72 w-full rounded-xl object-contain"
              />
            </div>
          </div>

          {/* Captured Snapshot Review & Explicit Upload Confirmation */}
          {capturedPreviewUrl && (
            <form onSubmit={handleAnalyzeSnapshot} className="space-y-3.5">
              <div className="overflow-hidden rounded-2xl border border-[#303030] bg-[#171717] p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px] text-[#10A37F]">
                  <span>Captured Snapshot Preview</span>
                  <span className="text-[#A3A3A3]">
                    {capturedDims ? `${capturedDims.width}×${capturedDims.height} · ` : ''}
                    {Math.round((capturedBlob?.size || 0) / 1024)} KB · {capturedBlob?.type}
                  </span>
                </div>
                <img
                  src={capturedPreviewUrl}
                  alt="Captured camera snapshot preview"
                  className="mx-auto max-h-80 w-auto rounded-xl object-contain"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#A3A3A3]">
                  Question for Jarvis Camera Vision
                </label>
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask Jarvis about objects, labels, scenes, or details in this snapshot..."
                  className="w-full rounded-xl border border-[#303030] bg-[#171717] px-4 py-2.5 text-sm text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {CAMERA_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setPrompt(q)}
                      className="rounded-lg border border-[#303030] bg-[#262626] px-2.5 py-1 text-[11px] text-[#A3A3A3] transition hover:border-[#10A37F]/50 hover:text-[#F5F5F5]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#10A37F]/35 bg-[#10A37F]/10 px-3.5 py-3 text-xs text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={confirmUpload}
                  onChange={(e) => setConfirmUpload(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-[#10A37F]"
                />
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#10A37F]" />
                  <span>
                    I have reviewed this captured snapshot and confirm sending it to Jarvis for Gemini Vision analysis.
                  </span>
                </span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!confirmUpload || isAnalyzing}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#10A37F] px-5 py-2.5 text-xs font-medium text-white transition hover:bg-[#0E8F70] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Analyzing Snapshot ({uploadProgress}%)</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>Analyze Snapshot</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {cameraState === 'IDLE' && !capturedPreviewUrl && (
            <div className="flex items-center gap-2.5 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3 text-xs text-[#A3A3A3]">
              <CheckSquare className="h-4 w-4 shrink-0 text-[#10A37F]" />
              <span>
                Click <strong>Start Camera</strong> to authorize local camera preview, capture a single frame, review it, and confirm upload before analysis.
              </span>
            </div>
          )}
        </>
      )}
      </>
      )}
    </div>
  );
}
