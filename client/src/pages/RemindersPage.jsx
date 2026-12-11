import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAssistant } from '../hooks/useAssistant';
import {
  completeReminderApi,
  createReminderApi,
  deleteReminderApi,
  fetchReminders,
  fetchSchedulerStatusApi,
  pauseSchedulerApi,
  resumeSchedulerApi,
  updateReminderApi,
} from '../services/proactiveService';
import { getSpeechRecognitionConstructor, mapRecognitionError } from '../services/voiceService';
import { formatDateTime } from '../utils/dateFormatter';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const RECURRENCES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'];
const CATEGORIES = ['GENERAL', 'WORK', 'STUDY', 'HEALTH', 'PERSONAL', 'PROJECT', 'FINANCE'];
const FILTER_TABS = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Completed' },
  { id: 'paused', label: 'Paused' },
  { id: 'all', label: 'All' },
];

const PRIORITY_STYLES = {
  URGENT: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
  HIGH: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  MEDIUM: 'border-cyan-400/35 bg-cyan-500/12 text-cyan-200',
  LOW: 'border-slate-400/30 bg-slate-500/15 text-slate-300',
};

function toLocalDateTimeInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function RemindersPage() {
  const { settings, pushToast, speakText } = useAssistant();
  const defaultTz = settings.defaultTimezone || 'Asia/Kolkata';

  const [reminders, setReminders] = useState([]);
  const [counts, setCounts] = useState({ total: 0, upcoming: 0, overdue: 0, completed: 0, paused: 0 });
  const [scheduler, setScheduler] = useState(null);
  const [activeTab, setActiveTab] = useState('upcoming');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  // Natural Language + Voice Creator
  const [nlPrompt, setNlPrompt] = useState('');
  const [isCreatingNl, setIsCreatingNl] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);

  // Structured Create Form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [formState, setFormState] = useState({
    title: '',
    description: '',
    dueLocal: '',
    priority: 'MEDIUM',
    recurrence: 'NONE',
    category: 'GENERAL',
    timezone: defaultTz,
  });

  // Inline Edit
  const [editingId, setEditingId] = useState(null);
  const [editState, setEditState] = useState({
    title: '',
    description: '',
    dueLocal: '',
    priority: 'MEDIUM',
    recurrence: 'NONE',
    category: 'GENERAL',
    timezone: defaultTz,
  });

  // Delete Confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const loadData = useCallback(async (tab = activeTab, cat = categoryFilter) => {
    setError('');
    try {
      const [remRes, schedRes] = await Promise.all([
        fetchReminders({ filter: tab, category: cat }),
        fetchSchedulerStatusApi().catch(() => null),
      ]);
      setReminders(remRes.reminders);
      setCounts(remRes.counts);
      if (schedRes) setScheduler(schedRes);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load reminders.');
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, categoryFilter]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [remRes, schedRes] = await Promise.all([
          fetchReminders({ filter: activeTab, category: categoryFilter }),
          fetchSchedulerStatusApi().catch(() => null),
        ]);
        if (!active) return;
        setReminders(remRes.reminders);
        setCounts(remRes.counts);
        if (schedRes) setScheduler(schedRes);
      } catch (err) {
        if (!active) return;
        setError(err?.response?.data?.message || 'Unable to load reminders.');
      } finally {
        if (active) setIsLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [activeTab, categoryFilter]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup
        }
      }
    };
  }, []);

  const submitNaturalReminder = async (textOverride = null) => {
    const input = (typeof textOverride === 'string' ? textOverride : nlPrompt).trim();
    if (!input || isCreatingNl) return;

    setIsCreatingNl(true);
    setError('');
    try {
      const created = await createReminderApi({
        naturalText: input,
        timezone: defaultTz,
      });
      setNlPrompt('');
      pushToast({
        title: 'Reminder Scheduled',
        message: `${created.title} (${formatDateTime(created.dueAt)})`,
        category: 'REMINDER',
      });
      if (settings.voiceResponsesEnabled) {
        speakText(`Reminder scheduled: ${created.title}.`);
      }
      await loadData(activeTab, categoryFilter);
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not schedule reminder.');
    } finally {
      setIsCreatingNl(false);
    }
  };

  const handleToggleVoice = () => {
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      setIsListening(false);
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setError('Speech recognition is unavailable in this browser.');
      return;
    }

    const rec = new RecognitionCtor();
    rec.lang = settings.recognitionLang || 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    let finalText = '';

    rec.onstart = () => setIsListening(true);
    rec.onresult = (e) => {
      let fin = '';
      let inter = '';
      for (let i = 0; i < e.results.length; i += 1) {
        const t = e.results[i]?.[0]?.transcript || '';
        if (e.results[i].isFinal) fin += `${t} `;
        else inter += `${t} `;
      }
      if (fin.trim()) finalText = fin.trim();
      setNlPrompt([fin.trim(), inter.trim()].filter(Boolean).join(' ').trim());
    };
    rec.onerror = (e) => {
      const mapped = mapRecognitionError(e?.error);
      if (mapped) setError(mapped.message);
      setIsListening(false);
    };
    rec.onend = () => {
      recognitionRef.current = null;
      setIsListening(false);
      if (finalText && settings.autoSubmitVoice) {
        submitNaturalReminder(finalText);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setIsListening(false);
      setError('Could not start microphone.');
    }
  };

  const handleCreateCustom = async (e) => {
    e.preventDefault();
    if (!formState.title.trim() || !formState.dueLocal || isCreatingNl) return;

    const dueIso = new Date(formState.dueLocal).toISOString();
    setIsCreatingNl(true);
    setError('');
    try {
      const created = await createReminderApi({
        title: formState.title.trim(),
        description: formState.description.trim(),
        dueAt: dueIso,
        priority: formState.priority,
        recurrence: formState.recurrence,
        category: formState.category,
        timezone: formState.timezone,
      });
      setShowCustomForm(false);
      setFormState({
        title: '',
        description: '',
        dueLocal: '',
        priority: 'MEDIUM',
        recurrence: 'NONE',
        category: 'GENERAL',
        timezone: defaultTz,
      });
      pushToast({
        title: 'Reminder Created',
        message: created.title,
        category: 'REMINDER',
      });
      await loadData(activeTab, categoryFilter);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to create reminder.');
    } finally {
      setIsCreatingNl(false);
    }
  };

  const startEditing = (rem) => {
    setEditingId(rem.id);
    setEditState({
      title: rem.title,
      description: rem.description || '',
      dueLocal: toLocalDateTimeInput(rem.dueAt),
      priority: rem.priority,
      recurrence: rem.recurrence,
      category: rem.category,
      timezone: rem.timezone || defaultTz,
    });
  };

  const handleSaveEdit = async (id) => {
    setBusyId(id);
    setError('');
    try {
      await updateReminderApi(id, {
        title: editState.title.trim(),
        description: editState.description.trim(),
        dueAt: editState.dueLocal ? new Date(editState.dueLocal).toISOString() : undefined,
        priority: editState.priority,
        recurrence: editState.recurrence,
        category: editState.category,
        timezone: editState.timezone,
      });
      setEditingId(null);
      await loadData(activeTab, categoryFilter);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to update reminder.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePauseReminder = async (rem) => {
    setBusyId(rem.id);
    try {
      const nextStatus = rem.status === 'PAUSED' ? 'ACTIVE' : 'PAUSED';
      await updateReminderApi(rem.id, { status: nextStatus });
      await loadData(activeTab, categoryFilter);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to update reminder state.');
    } finally {
      setBusyId(null);
    }
  };

  const handleComplete = async (id) => {
    setBusyId(id);
    try {
      await completeReminderApi(id);
      pushToast({ title: 'Reminder Completed', message: 'Marked completed.', category: 'REMINDER' });
      await loadData(activeTab, categoryFilter);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to mark reminder completed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDeleteId) return;
    setBusyId(confirmDeleteId);
    try {
      await deleteReminderApi(confirmDeleteId);
      setConfirmDeleteId(null);
      await loadData(activeTab, categoryFilter);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to delete reminder.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleGlobalScheduler = async () => {
    try {
      const updated = scheduler?.isPaused
        ? await resumeSchedulerApi()
        : await pauseSchedulerApi();
      setScheduler(updated);
      pushToast({
        title: updated.isPaused ? 'Scheduler Paused' : 'Scheduler Resumed',
        message: updated.isPaused
          ? 'Background reminder checks paused.'
          : 'Background reminder monitoring active.',
        category: 'SYSTEM',
      });
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to toggle scheduler state.');
    }
  };

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-5xl space-y-6 pb-8"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/12 pb-5">
          <div>
            <div className="font-mono text-[11px] tracking-[0.2em] text-cyan-400 uppercase">
              Proactive Alert Scheduler
            </div>
            <h1 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-bold tracking-wider text-white uppercase sm:text-3xl">
              <BellRing className="h-6 w-6 text-cyan-400" />
              <span>Smart Reminders</span>
            </h1>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Create one-time or recurring reminders in natural language ({defaultTz}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scheduler && (
              <button
                type="button"
                onClick={handleToggleGlobalScheduler}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-[11px] font-semibold transition ${
                  scheduler.isPaused
                    ? 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                }`}
              >
                {scheduler.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                <span>Scheduler: {scheduler.isPaused ? 'Paused' : 'Active'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCustomForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/45 bg-cyan-500/18 px-3.5 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/28"
            >
              <Plus className="h-4 w-4" />
              <span>{showCustomForm ? 'Close Custom Form' : 'Custom Reminder'}</span>
            </button>
          </div>
        </div>

        {/* Natural Language Quick Reminder Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitNaturalReminder();
          }}
          className="glass-panel rounded-2xl border border-cyan-400/25 p-5"
        >
          <div className="mb-2 flex items-center justify-between font-mono text-[11px] tracking-wider text-cyan-300 uppercase">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Natural Language Reminder
            </span>
            {isListening && <span className="text-rose-300">Listening...</span>}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              value={nlPrompt}
              onChange={(e) => setNlPrompt(e.target.value)}
              placeholder='Try "Remind me tomorrow at 9 AM to study Java" or "Every Monday at 8 AM to review my projects"'
              className="min-w-0 flex-1 rounded-xl border border-cyan-400/20 bg-slate-950/85 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={handleToggleVoice}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition ${
                  isListening
                    ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                    : 'border-cyan-400/30 bg-slate-900/70 text-cyan-200 hover:bg-cyan-500/15'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{isListening ? 'Stop' : 'Speak'}</span>
              </button>
              <button
                type="submit"
                disabled={isCreatingNl || !nlPrompt.trim()}
                className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-45"
              >
                {isCreatingNl && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Schedule</span>
              </button>
            </div>
          </div>
        </form>

        {/* Custom Structured Form */}
        <AnimatePresence>
          {showCustomForm && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleCreateCustom}
              className="glass-panel overflow-hidden rounded-2xl border border-cyan-400/30 p-5"
            >
              <h2 className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                Custom Reminder Details
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-mono text-[10px] text-slate-400 uppercase">Title</label>
                  <input
                    type="text"
                    required
                    value={formState.title}
                    onChange={(e) => setFormState((s) => ({ ...s, title: e.target.value }))}
                    placeholder="e.g. Submit OS Lab Report"
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-slate-400 uppercase">Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={formState.dueLocal}
                    onChange={(e) => setFormState((s) => ({ ...s, dueLocal: e.target.value }))}
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-slate-400 uppercase">Recurrence</label>
                  <select
                    value={formState.recurrence}
                    onChange={(e) => setFormState((s) => ({ ...s, recurrence: e.target.value }))}
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  >
                    {RECURRENCES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-slate-400 uppercase">Priority</label>
                  <select
                    value={formState.priority}
                    onChange={(e) => setFormState((s) => ({ ...s, priority: e.target.value }))}
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-slate-400 uppercase">Category</label>
                  <select
                    value={formState.category}
                    onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-mono text-[10px] text-slate-400 uppercase">Description</label>
                  <input
                    type="text"
                    value={formState.description}
                    onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                    placeholder="Optional notes"
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/85 px-3.5 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomForm(false)}
                  className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingNl}
                  className="rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
                >
                  Save Reminder
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {error && (
          <div className="flex items-center justify-between rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100">
            <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />{error}</span>
            <button type="button" onClick={() => setError('')}><X className="h-4 w-4" /></button>
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {FILTER_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              const badge = tab.id === 'all' ? counts.total : counts[tab.id] || 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] transition ${
                    selected
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                      : 'border-white/10 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="rounded bg-white/10 px-1.5 text-[10px]">{badge}</span>
                </button>
              );
            })}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-white/15 bg-slate-950 px-3 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="ALL">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {/* Reminders List */}
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
          </div>
        ) : reminders.length === 0 ? (
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center">
            <CalendarClock className="h-10 w-10 text-cyan-400/60" />
            <h3 className="mt-3 font-display text-base font-semibold text-white uppercase">
              No Reminders in "{activeTab}"
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Use natural language above or click Custom Reminder to schedule alerts.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {reminders.map((rem) => {
              const isEditing = editingId === rem.id;
              return (
                <div
                  key={rem.id}
                  className={`glass-panel rounded-2xl border p-4 transition ${
                    rem.isOverdue ? 'border-rose-400/45 bg-rose-500/5' : 'border-cyan-400/15'
                  }`}
                >
                  {isEditing ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        value={editState.title}
                        onChange={(e) => setEditState((s) => ({ ...s, title: e.target.value }))}
                        className="rounded-xl border border-cyan-400/30 bg-slate-950 px-3 py-2 text-sm text-white sm:col-span-2"
                      />
                      <input
                        type="datetime-local"
                        value={editState.dueLocal}
                        onChange={(e) => setEditState((s) => ({ ...s, dueLocal: e.target.value }))}
                        className="rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={editState.priority}
                          onChange={(e) => setEditState((s) => ({ ...s, priority: e.target.value }))}
                          className="rounded-xl border border-white/15 bg-slate-950 px-2 py-2 text-xs text-white"
                        >
                          {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                        <select
                          value={editState.recurrence}
                          onChange={(e) => setEditState((s) => ({ ...s, recurrence: e.target.value }))}
                          className="rounded-xl border border-white/15 bg-slate-950 px-2 py-2 text-xs text-white"
                        >
                          {RECURRENCES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <select
                          value={editState.category}
                          onChange={(e) => setEditState((s) => ({ ...s, category: e.target.value }))}
                          className="rounded-xl border border-white/15 bg-slate-950 px-2 py-2 text-xs text-white"
                        >
                          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="flex justify-end gap-2 sm:col-span-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(rem.id)}
                          disabled={busyId === rem.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-100"
                        >
                          <Check className="h-3.5 w-3.5" /> Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${PRIORITY_STYLES[rem.priority] || PRIORITY_STYLES.MEDIUM}`}>
                            {rem.priority}
                          </span>
                          <span className="rounded-full border border-white/10 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                            {rem.category}
                          </span>
                          {rem.recurrence !== 'NONE' && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-500/12 px-2 py-0.5 font-mono text-[10px] text-cyan-200">
                              <Repeat className="h-2.5 w-2.5" /> {rem.recurrence}
                            </span>
                          )}
                          {rem.isOverdue && (
                            <span className="rounded-full border border-rose-400/45 bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-200">
                              OVERDUE
                            </span>
                          )}
                        </div>
                        <h3 className={`mt-2 text-sm font-semibold ${rem.status === 'COMPLETED' ? 'text-slate-400 line-through' : 'text-white'}`}>
                          {rem.title}
                        </h3>
                        {rem.description && (
                          <p className="mt-1 text-xs text-slate-400">{rem.description}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1 text-cyan-300">
                            <Clock className="h-3 w-3" /> {formatDateTime(rem.dueAt)}
                          </span>
                          <span>TZ: {rem.timezone}</span>
                          {rem.triggerCount > 0 && <span>Triggered {rem.triggerCount}x</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {rem.status !== 'COMPLETED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleComplete(rem.id)}
                              disabled={busyId === rem.id}
                              title="Mark completed"
                              className="rounded-lg p-1.5 text-emerald-300 transition hover:bg-emerald-500/15"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePauseReminder(rem)}
                              disabled={busyId === rem.id}
                              title={rem.status === 'PAUSED' ? 'Resume reminder' : 'Pause reminder'}
                              className="rounded-lg p-1.5 text-amber-300 transition hover:bg-amber-500/15"
                            >
                              {rem.status === 'PAUSED' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditing(rem)}
                          title="Edit reminder"
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(rem.id)}
                          title="Delete reminder"
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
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
                Delete Reminder?
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                This will permanently cancel and remove this scheduled reminder.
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
                  onClick={handleDeleteConfirm}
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
