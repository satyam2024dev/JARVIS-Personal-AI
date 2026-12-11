import { Activity, Clock, FileJson, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import CameraWatchConditionsPanel from './CameraWatchConditionsPanel';
import {
  buildCameraSessionReport,
  downloadCameraSessionReport,
} from '../utils/cameraSessionReport';
import { formatMessageTime } from '../utils/dateFormatter';

function formatDuration(ms = 0) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}h ${minutes}m ${seconds}s`
    : minutes > 0
      ? `${minutes}m ${seconds}s`
      : `${seconds}s`;
}

function statusTone(status) {
  return status === 'COMPLETED'
    ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
    : 'border-rose-400/35 bg-rose-500/10 text-rose-200';
}

export default function CameraSessionDashboard({
  monitorState,
  observations = [],
  visualEvents = [],
  watchConditions = [],
  watchAlerts = [],
  suppressedAlertCount = 0,
  voiceAlertsEnabled = false,
  voiceAlertsMuted = false,
  speechSynthesisSupported = false,
  voiceAlertQueueCount = 0,
  voiceAlertNotice = '',
  spokenVoiceAlerts = [],
  temporalSummary = null,
  sessionStartedAt = null,
  sessionEndedAt = null,
  nowMs = 0,
  onAddCondition,
  onUpdateCondition,
  onToggleCondition,
  onRemoveCondition,
  onDismissAlert,
  onClearAlerts,
  onToggleVoiceAlerts,
  onToggleVoiceAlertsMute,
}) {
  const [clockMs, setClockMs] = useState(() => nowMs);
  const displayNowMs = monitorState === 'MONITORING' ? clockMs : nowMs;
  useEffect(() => {
    if (monitorState !== 'MONITORING') return undefined;
    const timer = setInterval(() => setClockMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [monitorState]);

  const report = useMemo(
    () =>
      buildCameraSessionReport({
        observations,
        visualEvents,
        watchConditions,
        watchAlerts,
        suppressedAlertCount,
        temporalSummary,
        sessionStartedAt,
        sessionEndedAt,
        nowMs: displayNowMs,
      }),
    [
      observations,
      visualEvents,
      watchConditions,
      watchAlerts,
      suppressedAlertCount,
      temporalSummary,
      sessionStartedAt,
      sessionEndedAt,
      displayNowMs,
    ]
  );

  const elapsedMs = report.session.durationMs;
  const displayedObservations = report.observations;
  const latest = observations.find((item) => item.status === 'COMPLETED');

  const exportReport = (format) => downloadCameraSessionReport(format, report, new Date(displayNowMs));

  return (
    <section aria-label="Camera session analytics dashboard" className="space-y-4">
      <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#10A37F]">
              <Activity className="h-4 w-4" />
              Camera Session Dashboard
            </div>
            <p className="mt-1 text-xs text-[#A3A3A3]">
              Bounded session analytics from sampled scene descriptions. Camera frames are not included or stored.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={report.statistics.observationCount === 0}
              onClick={() => exportReport('json')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#303030] bg-[#262626] px-3 py-2 text-xs text-[#F5F5F5] hover:bg-[#303030] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FileJson className="h-3.5 w-3.5 text-[#10A37F]" /> Export JSON
            </button>
            <button
              type="button"
              disabled={report.statistics.observationCount === 0}
              onClick={() => exportReport('csv')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#303030] bg-[#262626] px-3 py-2 text-xs text-[#F5F5F5] hover:bg-[#303030] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#10A37F]" /> Export CSV
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {[
            ['Session duration', formatDuration(elapsedMs)],
            ['Frames analyzed', report.statistics.completedObservationCount],
            ['Failed samples', report.statistics.failedObservationCount],
            ['Unique objects', report.statistics.uniqueObjectCount],
            ['Visual events', report.statistics.visualEventCount],
            ['Alerts / suppressed', `${report.statistics.alertCount} / ${report.statistics.suppressedAlertCount}`],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-xl border border-[#303030] bg-[#171717] p-3">
              <div className="font-mono text-[9px] uppercase text-[#737373]">{label}</div>
              <div className="mt-1 truncate text-sm font-semibold text-[#F5F5F5]">{value}</div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-[#A3A3A3]">
          <span>State: {monitorState}</span>
          {sessionStartedAt && <span>Started: {formatMessageTime(sessionStartedAt)}</span>}
          {sessionEndedAt && <span>Ended: {formatMessageTime(sessionEndedAt)}</span>}
          <span>Scene changes: {report.statistics.sceneChangeCount}</span>
          <span>Watch rules: {report.statistics.watchConditionCount}</span>
        </div>

        {temporalSummary?.summary && (
          <div className="mt-3 rounded-xl border border-[#10A37F]/30 bg-[#10A37F]/10 p-3">
            <div className="font-mono text-[10px] uppercase text-[#10A37F]">Session scene summary</div>
            <p className="mt-1 text-xs leading-relaxed text-[#F5F5F5]">{temporalSummary.summary}</p>
          </div>
        )}
        {!temporalSummary?.summary && latest && (
          <div className="mt-3 rounded-xl border border-[#303030] bg-[#171717] p-3 text-xs text-[#A3A3A3]">
            Latest scene: {latest.description || latest.summary}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase text-[#10A37F]">
            <Clock className="h-3.5 w-3.5" />
            Observation Timeline ({displayedObservations.length}/20)
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[9px] text-[#737373]">
            <ShieldCheck className="h-3 w-3" /> Session-only text metadata
          </span>
        </div>
        {displayedObservations.length === 0 ? (
          <p className="text-xs text-[#737373]">Start monitoring to add timestamped observations to this session.</p>
        ) : (
          <ol className="relative space-y-2 border-l border-[#303030] pl-4">
            {displayedObservations.map((observation) => (
              <li key={observation.id || `${observation.timestamp}-${observation.status}`} className="relative min-w-0">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#10A37F]" />
                <div className="min-w-0 rounded-xl border border-[#303030] bg-[#171717] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                    <time dateTime={observation.timestamp} className="text-[#A3A3A3]">
                      {formatMessageTime(observation.timestamp)}
                    </time>
                    <span className={`rounded border px-1.5 py-0.5 ${statusTone(observation.status)}`}>
                      {observation.status}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-xs text-[#F5F5F5]">
                    {observation.description || observation.summary || 'No scene description available.'}
                  </p>
                  {observation.objects?.length > 0 && (
                    <p className="mt-1 break-words font-mono text-[10px] text-[#A3A3A3]">
                      Objects: {observation.objects.slice(0, 30).join(', ')}
                    </p>
                  )}
                  {observation.limitations?.length > 0 && (
                    <p className="mt-1 break-words text-[10px] text-[#F59E0B]">
                      {observation.limitations.slice(0, 2).join(' · ')}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <CameraWatchConditionsPanel
        watchConditions={watchConditions}
        visualEvents={visualEvents}
        watchAlerts={watchAlerts}
        suppressedAlertCount={suppressedAlertCount}
        voiceAlertsEnabled={voiceAlertsEnabled}
        voiceAlertsMuted={voiceAlertsMuted}
        speechSynthesisSupported={speechSynthesisSupported}
        voiceAlertQueueCount={voiceAlertQueueCount}
        voiceAlertNotice={voiceAlertNotice}
        spokenVoiceAlerts={spokenVoiceAlerts}
        onToggleVoiceAlerts={onToggleVoiceAlerts}
        onToggleVoiceAlertsMute={onToggleVoiceAlertsMute}
        nowMs={displayNowMs}
        onAddCondition={onAddCondition}
        onUpdateCondition={onUpdateCondition}
        onToggleCondition={onToggleCondition}
        onRemoveCondition={onRemoveCondition}
        onDismissAlert={onDismissAlert}
        onClearAlerts={onClearAlerts}
      />
    </section>
  );
}
