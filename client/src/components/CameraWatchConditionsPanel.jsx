import {
  AlertCircle,
  BellRing,
  Clock,
  Eye,
  Filter,
  Pause,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { WATCH_CONDITION_TYPES } from '../services/visionService';
import { formatMessageTime } from '../utils/dateFormatter';

function getAlertSeverity(alert) {
  const confidence = String(alert.confidence || 'MEDIUM').toUpperCase();
  return ['HIGH', 'MEDIUM', 'LOW'].includes(confidence) ? confidence : 'MEDIUM';
}

function getCooldownRemainingMs(alert, watchConditions, nowMs) {
  const condition = watchConditions.find((item) => item.id === alert.conditionId);
  const triggeredAt = Date.parse(alert.timestamp || '');
  if (!Number.isFinite(triggeredAt)) return 0;
  const cooldownMs = Number(alert.cooldownMs) || Number(condition?.cooldownMs) || 0;
  return Math.max(0, triggeredAt + cooldownMs - nowMs);
}

export default function CameraWatchConditionsPanel({
  watchConditions = [],
  visualEvents = [],
  watchAlerts = [],
  suppressedAlertCount = 0,
  voiceAlertsEnabled = false,
  voiceAlertsMuted = false,
  speechSynthesisSupported = false,
  voiceAlertQueueCount = 0,
  voiceAlertNotice = '',
  spokenVoiceAlerts = [],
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
  const [condType, setCondType] = useState('NEW_OBJECT_APPEARS');
  const [label, setLabel] = useState('');
  const [targetObject, setTargetObject] = useState('');
  const [cooldownSec, setCooldownSec] = useState(30);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState('');
  const [eventFilter, setEventFilter] = useState('ALL');

  const selectedMeta = WATCH_CONDITION_TYPES.find((t) => t.value === condType);
  const eventTypes = Array.from(new Set(visualEvents.map((event) => event.eventType).filter(Boolean))).sort();
  const filteredEvents = eventFilter === 'ALL'
    ? visualEvents
    : visualEvents.filter((event) => event.eventType === eventFilter);

  const announcementTone = (status) => status === 'SPOKEN'
    ? 'text-emerald-200'
    : status === 'SPEAKING'
      ? 'text-cyan-200'
      : status === 'FAILED' || status === 'UNAVAILABLE'
        ? 'text-rose-200'
        : 'text-slate-400';

  const resetForm = () => {
    setCondType('NEW_OBJECT_APPEARS');
    setLabel('');
    setTargetObject('');
    setCooldownSec(30);
    setEditingId(null);
    setFormError('');
  };

  const handleSubmitCondition = (e) => {
    e.preventDefault();
    setFormError('');
    const cooldownMs = Math.max(10, Number(cooldownSec) || 30) * 1000;
    const payload = {
      type: condType,
      label: label.trim() || selectedMeta?.label || condType,
      targetObject: selectedMeta?.supportsTarget ? targetObject.trim() : '',
      cooldownMs,
    };

    const res = editingId
      ? onUpdateCondition(editingId, payload)
      : onAddCondition(payload);

    if (!res?.ok) {
      setFormError(res?.error || 'Unable to save watch condition.');
      return;
    }
    resetForm();
  };

  const beginEdit = (cond) => {
    setEditingId(cond.id);
    setCondType(cond.type);
    setLabel(cond.label || '');
    setTargetObject(cond.targetObject || '');
    setCooldownSec(Math.max(10, Math.round((cond.cooldownMs || 30000) / 1000)));
    setFormError('');
  };

  return (
    <div className="space-y-4">
      {/* Watch Conditions Configurator */}
      <div className="space-y-3 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#10A37F] uppercase">
            <Eye className="h-3.5 w-3.5" />
            <span>Session Watch Conditions ({watchConditions.length}/10)</span>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#737373]">
            <ShieldCheck className="h-3 w-3 text-[#10A37F]" />
            Session-scoped · No biometrics
          </span>
        </div>

        <form onSubmit={handleSubmitCondition} className="grid gap-2.5 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <select
              aria-label="Watch condition type"
              value={condType}
              onChange={(e) => setCondType(e.target.value)}
              className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
            >
              {WATCH_CONDITION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-4">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Rule label (optional)"
              aria-label="Watch rule label"
              className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <input
              type="number"
              min={10}
              max={300}
              value={cooldownSec}
              onChange={(e) => setCooldownSec(e.target.value)}
              aria-label="Cooldown seconds"
              title="Cooldown (seconds, min 10)"
              className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#10A37F] focus:border-[#10A37F] focus:outline-none"
            />
          </div>

          <div className="flex gap-1.5 sm:col-span-2">
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#10A37F] px-3 py-2 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{editingId ? 'Save' : 'Add'}</span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-xl border border-[#303030] bg-[#262626] px-2.5 text-xs text-[#A3A3A3]"
              >
                Cancel
              </button>
            )}
          </div>

          {selectedMeta?.supportsTarget && (
            <div className="sm:col-span-12">
              <input
                type="text"
                value={targetObject}
                onChange={(e) => setTargetObject(e.target.value)}
                placeholder="Optional target object or text keyword (e.g., coffee mug, laptop, READY)"
                aria-label="Watch target keyword"
                className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3 py-1.5 text-xs text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none"
              />
            </div>
          )}
        </form>

        {formError && (
          <div className="flex items-center gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-2 text-[11px] text-red-100">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
            <span>{formError}</span>
          </div>
        )}

        {watchConditions.length === 0 ? (
          <p className="text-xs text-[#737373]">
            No active watch rules. Add a rule above to get alerted when objects appear, leave, or scene changes occur.
          </p>
        ) : (
          <div className="space-y-2">
            {watchConditions.map((cond) => (
              <div
                key={cond.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                        cond.enabled
                          ? 'border-[#10A37F]/40 bg-[#10A37F]/15 text-[#10A37F]'
                          : 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-amber-200'
                      }`}
                    >
                      {cond.enabled ? 'ACTIVE' : 'PAUSED'}
                    </span>
                    <span className="font-semibold text-[#F5F5F5]">{cond.label}</span>
                    {cond.targetObject && (
                      <span className="rounded border border-[#10A37F]/35 bg-[#10A37F]/12 px-1.5 py-0.5 font-mono text-[10px] text-[#10A37F]">
                        Target: {cond.targetObject}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-[#737373]">
                      Cooldown: {Math.round(cond.cooldownMs / 1000)}s
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onToggleCondition(cond.id)}
                    aria-label={cond.enabled ? `Pause ${cond.label}` : `Enable ${cond.label}`}
                    className="rounded-lg border border-[#303030] bg-[#262626] p-1.5 text-[#A3A3A3] hover:text-[#F5F5F5]"
                  >
                    {cond.enabled ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => beginEdit(cond)}
                    aria-label={`Edit ${cond.label}`}
                    className="rounded-lg border border-[#303030] bg-[#262626] p-1.5 text-[#A3A3A3] hover:text-[#F5F5F5]"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveCondition(cond.id)}
                    aria-label={`Delete ${cond.label}`}
                    className="rounded-lg border border-[#303030] bg-[#262626] p-1.5 text-[#A3A3A3] hover:border-[#EF4444]/40 hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <section aria-label="Spoken visual alerts" className="space-y-3 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#10A37F] uppercase">
              <Volume2 className="h-3.5 w-3.5" />
              <span>Spoken Visual Alerts</span>
            </div>
            <p className="mt-1 text-[10px] text-[#A3A3A3]">
              Speaks new, sufficiently supported events and matching watch alerts while monitoring is active.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!speechSynthesisSupported}
              aria-pressed={voiceAlertsEnabled}
              onClick={onToggleVoiceAlerts}
              className={`rounded-lg border px-3 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${voiceAlertsEnabled ? 'border-[#10A37F] bg-[#10A37F]/15 text-[#10A37F]' : 'border-[#303030] bg-[#262626] text-[#F5F5F5]'}`}
            >
              {voiceAlertsEnabled ? 'Disable voice alerts' : 'Enable voice alerts'}
            </button>
            <button
              type="button"
              aria-pressed={voiceAlertsMuted}
              onClick={onToggleVoiceAlertsMute}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#303030] bg-[#262626] px-3 py-1.5 text-[11px] text-[#F5F5F5] hover:bg-[#303030]"
            >
              {voiceAlertsMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              {voiceAlertsMuted ? 'Unmute alerts' : 'Mute alerts'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-[#A3A3A3]">
          <span>{speechSynthesisSupported ? 'Speech output available' : 'Speech synthesis unsupported'}</span>
          <span>{voiceAlertsEnabled ? 'Voice alerts enabled' : 'Voice alerts disabled'}</span>
          <span>{voiceAlertQueueCount} queued</span>
        </div>
        {voiceAlertNotice && <p role="status" className="text-xs text-[#F59E0B]">{voiceAlertNotice}</p>}

        {spokenVoiceAlerts.length > 0 && (
          <div className="space-y-2">
            <div className="font-mono text-[10px] uppercase text-[#737373]">Announcement history</div>
            <ul className="jarvis-scroll max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {spokenVoiceAlerts.map((alert) => (
                <li key={alert.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-lg border border-[#303030] bg-[#171717] px-2.5 py-2 text-[11px]">
                  <span className="min-w-0 flex-1 text-[#F5F5F5]">{alert.text}</span>
                  <span className={`font-mono text-[9px] uppercase ${announcementTone(alert.status)}`}>
                    {alert.priority} · {alert.status}
                  </span>
                  <time className="w-full font-mono text-[9px] text-[#737373]">{formatMessageTime(alert.timestamp)}</time>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Watch Alerts & Visual Events Grid */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Triggered Alerts */}
        <div className="space-y-2.5 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#10A37F] uppercase">
              <BellRing className="h-3.5 w-3.5" />
              <span>Watch Alerts ({watchAlerts.length})</span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px] text-[#A3A3A3]">
              {suppressedAlertCount > 0 && <span>Suppressed: {suppressedAlertCount}</span>}
              {watchAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAlerts}
                  className="text-[#EF4444] hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {watchAlerts.length === 0 ? (
            <p className="text-xs text-[#737373]">No watch alerts triggered in this session.</p>
          ) : (
            <div className="jarvis-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
              {watchAlerts.map((al) => (
                <div
                  key={al.id}
                  className="space-y-1 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9px]">
                    <span className={`rounded border px-1.5 py-0.5 ${
                      getAlertSeverity(al) === 'HIGH'
                        ? 'border-[#EF4444]/40 bg-[#EF4444]/15 text-red-200'
                        : getAlertSeverity(al) === 'LOW'
                          ? 'border-[#303030] bg-[#262626] text-[#A3A3A3]'
                          : 'border-[#F59E0B]/35 bg-[#F59E0B]/12 text-amber-200'
                    }`}>
                      {getAlertSeverity(al)} SEVERITY
                    </span>
                    {(() => {
                      const remaining = getCooldownRemainingMs(al, watchConditions, nowMs);
                      return (
                        <span className={remaining > 0 ? 'text-[#10A37F]' : 'text-[#A3A3A3]'}>
                          Cooldown {remaining > 0 ? `ACTIVE · ${Math.ceil(remaining / 1000)}s` : 'READY'}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-amber-100">{al.conditionLabel}</span>
                    <button
                      type="button"
                      onClick={() => onDismissAlert(al.id)}
                      aria-label="Dismiss alert"
                      className="text-amber-200/70 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[#F5F5F5]">{al.message}</p>
                  <div className="flex flex-wrap gap-2 font-mono text-[10px] text-amber-200/80">
                    <span>{formatMessageTime(al.timestamp)}</span>
                    <span>· Conf: {al.confidence}</span>
                  </div>
                  {al.limitations?.length > 0 && (
                    <p className="text-[10px] text-[#A3A3A3]">{al.limitations[0]}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Visual Events Log */}
        <div className="space-y-2.5 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#10A37F] uppercase">
              <Clock className="h-3.5 w-3.5" />
              <span>Detected Visual Events ({filteredEvents.length}{eventFilter === 'ALL' ? '' : `/${visualEvents.length}`})</span>
            </div>
            <label className="flex items-center gap-1.5 font-mono text-[9px] text-[#A3A3A3]">
              <Filter className="h-3 w-3" />
              <span className="sr-only">Filter visual event history</span>
              <select
                aria-label="Visual event filter"
                value={eventFilter}
                onChange={(event) => setEventFilter(event.target.value)}
                className="max-w-40 rounded-lg border border-[#303030] bg-[#171717] px-2 py-1 text-[10px] text-[#F5F5F5]"
              >
                <option value="ALL">All event types</option>
                {eventTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </label>
          </div>

          {filteredEvents.length === 0 ? (
            <p className="text-xs text-[#737373]">
              {visualEvents.length === 0
                ? 'No transition events detected yet (requires 2+ sampled frames).'
                : 'No events match this filter.'}
            </p>
          ) : (
            <div className="jarvis-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
              {filteredEvents.map((ev, index) => (
                <div
                  key={`${ev.eventId}-${ev.firstObservedAt}-${index}`}
                  className="space-y-1 rounded-xl border border-[#303030] bg-[#171717] p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
                    <span className="rounded border border-[#10A37F]/35 bg-[#10A37F]/12 px-1.5 py-0.5 text-[#10A37F]">
                      {ev.eventType}
                    </span>
                    <span className="text-[#A3A3A3]">
                      First: {formatMessageTime(ev.firstObservedAt)}
                      {ev.lastObservedAt && ev.lastObservedAt !== ev.firstObservedAt
                        ? ` · Last: ${formatMessageTime(ev.lastObservedAt)}`
                        : ''}
                    </span>
                  </div>
                  <p className="text-[#F5F5F5]">{ev.description}</p>
                  <div className="font-mono text-[10px] text-[#A3A3A3]">
                    Conf: {ev.confidence} · {ev.limitations?.[0] || ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
