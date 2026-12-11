import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAssistant } from '../hooks/useAssistant';
import {
  addPlannerTaskApi,
  deletePlannerTaskApi,
  fetchTodayPlanApi,
  generateDailyPlanApi,
  rescheduleUnfinishedApi,
  updatePlannerTaskApi,
} from '../services/proactiveService';
import { formatDateTime } from '../utils/dateFormatter';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const PRIORITY_BADGES = {
  URGENT: 'border-rose-400/45 bg-rose-500/18 text-rose-200',
  HIGH: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  MEDIUM: 'border-cyan-400/35 bg-cyan-500/12 text-cyan-200',
  LOW: 'border-slate-400/30 bg-slate-500/15 text-slate-300',
};

function getTargetDateKey(dayOffset = 0, timezone = 'Asia/Kolkata') {
  const target = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export default function PlannerPage() {
  const { settings, pushToast } = useAssistant();
  const timezone = settings.defaultTimezone || 'Asia/Kolkata';

  const [dayOffset, setDayOffset] = useState(0); // 0 = Today, 1 = Tomorrow
  const dateKey = getTargetDateKey(dayOffset, timezone);

  const [plan, setPlan] = useState(null);
  const [overdueTasks, setOverdueTasks] = useState([]);
  const [dayReminders, setDayReminders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [goalPrompt, setGoalPrompt] = useState('');
  const [error, setError] = useState('');

  // Add item form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newItem, setNewItem] = useState({
    title: '',
    startTime: '09:00',
    endTime: '10:00',
    estimatedMinutes: 60,
    priority: 'MEDIUM',
    notes: '',
  });
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState(null);

  const loadPlanner = useCallback(async (targetKey) => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetchTodayPlanApi({ dateKey: targetKey, timezone });
      setPlan(res.plan);
      setOverdueTasks(res.overdueTasks || []);
      setDayReminders(res.dayReminders || []);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load daily planner.');
    } finally {
      setIsLoading(false);
    }
  }, [timezone]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const res = await fetchTodayPlanApi({ dateKey, timezone });
        if (!active) return;
        setPlan(res.plan);
        setOverdueTasks(res.overdueTasks || []);
        setDayReminders(res.dayReminders || []);
      } catch (err) {
        if (!active) return;
        setError(err?.response?.data?.message || 'Unable to load daily planner.');
      } finally {
        if (active) setIsLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [dateKey, timezone]);

  const handleGenerateAiPlan = async (mode = 'PLAN') => {
    if (isGenerating) return;
    setIsGenerating(true);
    setError('');
    try {
      const res =
        mode === 'RESCHEDULE'
          ? await rescheduleUnfinishedApi({ dateKey, timezone, goalPrompt })
          : await generateDailyPlanApi({ dateKey, timezone, goalPrompt });
      setPlan(res.plan);
      setOverdueTasks(res.overdueTasks || []);
      pushToast({
        title: mode === 'RESCHEDULE' ? 'Reschedule Suggestions Ready' : 'AI Schedule Generated',
        message: 'Review suggestions below and click Add to Plan to adopt any block.',
        category: 'PLANNER',
      });
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to generate AI daily schedule.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddManualItem = async (e) => {
    e.preventDefault();
    if (!newItem.title.trim()) return;
    setError('');
    try {
      const res = await addPlannerTaskApi({
        dateKey,
        timezone,
        ...newItem,
        estimatedMinutes: Number(newItem.estimatedMinutes) || 30,
      });
      setPlan(res.plan);
      setShowAddForm(false);
      setNewItem({
        title: '',
        startTime: '09:00',
        endTime: '10:00',
        estimatedMinutes: 60,
        priority: 'MEDIUM',
        notes: '',
      });
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to add planner item.');
    }
  };

  const handleAdoptAiBlock = async (block) => {
    setError('');
    try {
      const res = await addPlannerTaskApi({
        dateKey,
        timezone,
        title: block.title,
        startTime: block.startTime || '',
        endTime: block.endTime || '',
        estimatedMinutes: block.estimatedMinutes || 30,
        priority: block.priority || 'MEDIUM',
        notes: block.notes || '',
        linkedTaskId: block.linkedTaskId || null,
        isAiSuggested: true,
      });
      setPlan(res.plan);
      pushToast({ title: 'Added to Schedule', message: block.title, category: 'PLANNER' });
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to add suggested block.');
    }
  };

  const handleToggleItemDone = async (item) => {
    const nextStatus = item.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    try {
      const res = await updatePlannerTaskApi(item.id, { status: nextStatus });
      setPlan(res.plan);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update plan status.');
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!confirmDeleteItemId) return;
    try {
      const res = await deletePlannerTaskApi(confirmDeleteItemId);
      setPlan(res.plan);
      setConfirmDeleteItemId(null);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to delete plan item.');
    }
  };

  const items = plan?.items || [];
  const completedCount = items.filter((i) => i.status === 'COMPLETED').length;
  const aiSuggestions = plan?.aiRecommendations?.suggestedSchedule || [];
  const aiPriorities = plan?.aiRecommendations?.suggestedPriorities || [];

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-6xl space-y-6 pb-8"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#303030] pb-5">
          <div>
            <div className="text-[11px] font-medium tracking-wider text-[#10A37F] uppercase">
              Personalized Timeboxing Core
            </div>
            <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl">
              <CalendarDays className="h-6 w-6 text-[#10A37F]" />
              <span>AI Daily Planner</span>
            </h1>
            <p className="mt-1 text-xs text-[#A3A3A3] sm:text-sm">
              Plan {dayOffset === 0 ? 'Today' : 'Tomorrow'} ({dateKey}) · {completedCount}/{items.length} blocks done.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-[#303030] bg-[#1E1E1E] p-1">
              {[0, 1].map((offset) => (
                <button
                  key={offset}
                  type="button"
                  onClick={() => {
                    setDayOffset(offset);
                    loadPlanner(getTargetDateKey(offset, timezone));
                  }}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    dayOffset === offset
                      ? 'bg-[#262626] text-[#10A37F]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {offset === 0 ? 'Today' : 'Tomorrow'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#10A37F] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Task Block</span>
            </button>
          </div>
        </div>

        {/* AI Generator Controls */}
        <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={goalPrompt}
              onChange={(e) => setGoalPrompt(e.target.value)}
              placeholder='Optional focus goal, e.g. "Prepare Java collections and finish DSA practice"'
              className="min-w-0 flex-1 rounded-xl border border-[#303030] bg-[#171717] px-4 py-2.5 text-sm text-[#F5F5F5] placeholder-[#737373] transition focus:border-[#10A37F] focus:outline-none"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleGenerateAiPlan('PLAN')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#10A37F] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#0E8F70] disabled:opacity-50"
              >
                {isGenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>Generate AI Plan</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleGenerateAiPlan('RESCHEDULE')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-4 py-2.5 text-xs font-medium text-amber-200 transition hover:bg-[#F59E0B]/20 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reschedule Unfinished</span>
              </button>
            </div>
          </div>
          {plan?.summary && (
            <p className="mt-3 text-xs text-[#A3A3A3]">
              <strong className="text-[#F5F5F5]">{plan.aiRecommendations?.focusTheme || 'Focus'}:</strong> {plan.summary}
            </p>
          )}
        </div>

        {/* Add Manual Block Form */}
        <AnimatePresence>
          {showAddForm && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleAddManualItem}
              className="overflow-hidden rounded-2xl border border-[#10A37F]/40 bg-[#1E1E1E] p-5"
            >
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  value={newItem.title}
                  onChange={(e) => setNewItem((s) => ({ ...s, title: e.target.value }))}
                  placeholder="Schedule block title"
                  className="rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2 text-sm text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none sm:col-span-2"
                />
                <input
                  type="time"
                  value={newItem.startTime}
                  onChange={(e) => setNewItem((s) => ({ ...s, startTime: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
                />
                <input
                  type="time"
                  value={newItem.endTime}
                  onChange={(e) => setNewItem((s) => ({ ...s, endTime: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
                />
                <select
                  value={newItem.priority}
                  onChange={(e) => setNewItem((s) => ({ ...s, priority: e.target.value }))}
                  className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
                >
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <input
                  type="number"
                  min={5}
                  max={720}
                  value={newItem.estimatedMinutes}
                  onChange={(e) => setNewItem((s) => ({ ...s, estimatedMinutes: e.target.value }))}
                  placeholder="Minutes"
                  className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
                />
                <input
                  type="text"
                  value={newItem.notes}
                  onChange={(e) => setNewItem((s) => ({ ...s, notes: e.target.value }))}
                  placeholder="Optional notes"
                  className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none sm:col-span-2"
                />
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddForm(false)} className="rounded-lg border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#A3A3A3] hover:text-[#F5F5F5]">Cancel</button>
                <button type="submit" className="rounded-lg bg-[#10A37F] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0E8F70]">Add Block</button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {error && (
          <div className="flex items-center justify-between rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-red-100">
            <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-[#EF4444]" />{error}</span>
            <button type="button" onClick={() => setError('')}><X className="h-4 w-4" /></button>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-[#10A37F]" /></div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Scheduled Plan Blocks (7 cols) */}
            <div className="space-y-4 lg:col-span-7">
              <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5">
                <h2 className="text-sm font-semibold text-[#F5F5F5]">
                  Active Schedule ({items.length})
                </h2>

                {items.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#A3A3A3]">
                    No blocks scheduled for {dateKey} yet. Add a block manually or adopt AI suggestions.
                  </p>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#303030] bg-[#171717] p-3.5"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <button
                            type="button"
                            onClick={() => handleToggleItemDone(item)}
                            className="mt-0.5 text-[#737373] hover:text-[#10A37F]"
                            aria-label="Toggle completed"
                          >
                            {item.status === 'COMPLETED' ? (
                              <CheckCircle2 className="h-4 w-4 text-[#10A37F]" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${PRIORITY_BADGES[item.priority] || PRIORITY_BADGES.MEDIUM}`}>
                                {item.priority}
                              </span>
                              {(item.startTime || item.endTime) && (
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#10A37F]">
                                  <Clock className="h-3 w-3" /> {item.startTime}{item.endTime ? `–${item.endTime}` : ''}
                                </span>
                              )}
                              <span className="font-mono text-[10px] text-[#A3A3A3]">
                                {item.estimatedMinutes} min
                              </span>
                            </div>
                            <div className={`mt-1 text-sm font-medium ${item.status === 'COMPLETED' ? 'text-[#737373] line-through' : 'text-[#F5F5F5]'}`}>
                              {item.title}
                            </div>
                            {item.notes && <p className="mt-0.5 text-xs text-[#A3A3A3]">{item.notes}</p>}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteItemId(item.id)}
                          className="rounded-lg p-1 text-[#737373] hover:bg-[#EF4444]/15 hover:text-red-300"
                          aria-label="Delete item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* AI Suggestions (Non-Destructive) */}
              {aiSuggestions.length > 0 && (
                <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F5F5F5]">
                      <Sparkles className="h-4 w-4 text-[#10A37F]" />
                      <span>AI Schedule Suggestions</span>
                    </h2>
                    <span className="font-mono text-[10px] text-[#737373]">
                      Suggestions only · click + to add
                    </span>
                  </div>

                  <div className="mt-3 space-y-2">
                    {aiSuggestions.map((sug, idx) => (
                      <div
                        key={`${sug.title}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[10px] text-[#10A37F]">
                              {sug.startTime || '--:--'}–{sug.endTime || '--:--'} ({sug.estimatedMinutes}m)
                            </span>
                            <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${PRIORITY_BADGES[sug.priority] || PRIORITY_BADGES.MEDIUM}`}>
                              {sug.priority}
                            </span>
                          </div>
                          <div className="mt-0.5 font-medium text-[#F5F5F5]">{sug.title}</div>
                          {sug.notes && <div className="text-[11px] text-[#A3A3A3]">{sug.notes}</div>}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleAdoptAiBlock(sug)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#10A37F] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0E8F70]"
                        >
                          <Plus className="h-3 w-3" /> Add
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Side Context: Overdue Tasks, AI Priority Hints & Reminders (5 cols) */}
            <div className="space-y-4 lg:col-span-5">
              {overdueTasks.length > 0 && (
                <div className="rounded-2xl border border-[#EF4444]/35 bg-[#1E1E1E] p-4">
                  <h3 className="flex items-center gap-2 text-xs font-semibold text-red-200 uppercase">
                    <AlertTriangle className="h-4 w-4 text-[#EF4444]" />
                    <span>Overdue Tasks ({overdueTasks.length})</span>
                  </h3>
                  <div className="mt-3 space-y-2">
                    {overdueTasks.slice(0, 6).map((t) => (
                      <div key={t.id} className="rounded-xl border border-[#EF4444]/25 bg-[#171717] p-2.5 text-xs">
                        <div className="font-medium text-[#F5F5F5]">{t.title}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-red-300">
                          Due: {formatDateTime(t.dueDate)} · {t.priority}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {aiPriorities.length > 0 && (
                <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
                  <h3 className="text-xs font-semibold text-[#F5F5F5] uppercase">
                    AI Priority Recommendations
                  </h3>
                  <div className="mt-3 space-y-2">
                    {aiPriorities.map((p, idx) => (
                      <div key={`${p.title}-${idx}`} className="rounded-xl border border-[#303030] bg-[#171717] p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#F5F5F5]">{p.title}</span>
                          <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${PRIORITY_BADGES[p.suggestedPriority] || PRIORITY_BADGES.MEDIUM}`}>
                            {p.suggestedPriority}
                          </span>
                        </div>
                        {p.reason && <p className="mt-1 text-[11px] text-[#A3A3A3]">{p.reason}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
                <h3 className="text-xs font-semibold text-[#F5F5F5] uppercase">
                  Reminders for {dateKey} ({dayReminders.length})
                </h3>
                {dayReminders.length === 0 ? (
                  <p className="mt-2 text-xs text-[#737373]">No active reminders scheduled for this date.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {dayReminders.map((r) => (
                      <div key={r.id} className="rounded-xl border border-[#303030] bg-[#171717] p-2.5 text-xs">
                        <div className="font-medium text-[#F5F5F5]">{r.title}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#10A37F]">
                          {formatDateTime(r.dueAt)} · {r.priority}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </motion.div>

      <AnimatePresence>
        {confirmDeleteItemId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#EF4444]/40 bg-[#1E1E1E] p-6">
              <h3 className="text-base font-semibold text-[#F5F5F5]">Remove Schedule Block?</h3>
              <p className="mt-1 text-xs text-[#A3A3A3]">This removes the item from your daily schedule without affecting linked tasks.</p>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setConfirmDeleteItemId(null)} className="rounded-xl border border-[#303030] bg-[#262626] px-4 py-2 text-xs text-[#A3A3A3]">Cancel</button>
                <button type="button" onClick={handleConfirmDeleteItem} className="rounded-xl bg-[#EF4444] px-4 py-2 text-xs font-medium text-white hover:bg-red-600">Delete</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
