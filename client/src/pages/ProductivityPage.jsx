import { motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  BarChart3,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import {
  fetchAnalyticsDailyApi,
  fetchAnalyticsMonthlyApi,
  fetchAnalyticsOverviewApi,
  fetchAnalyticsWeeklyApi,
} from '../services/proactiveService';

const PRIORITY_COLORS = {
  HIGH: 'bg-rose-400',
  MEDIUM: 'bg-cyan-400',
  LOW: 'bg-sky-400',
};

export default function ProductivityPage() {
  const navigate = useNavigate();
  const { settings } = useAssistant();
  const timezone = settings.defaultTimezone || 'Asia/Kolkata';

  const [overview, setOverview] = useState(null);
  const [dailySeries, setDailySeries] = useState([]);
  const [weeklySeries, setWeeklySeries] = useState([]);
  const [monthlySeries, setMonthlySeries] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadAnalytics() {
      try {
        const [ov, d, w, m] = await Promise.all([
          fetchAnalyticsOverviewApi(timezone),
          fetchAnalyticsDailyApi(14, timezone),
          fetchAnalyticsWeeklyApi(8, timezone),
          fetchAnalyticsMonthlyApi(6, timezone),
        ]);
        if (!active) return;
        setOverview(ov);
        setDailySeries(d?.series || []);
        setWeeklySeries(w?.series || []);
        setMonthlySeries(m?.series || []);
      } catch (err) {
        if (!active) return;
        setError(err?.response?.data?.message || 'Unable to load productivity analytics.');
      } finally {
        if (active) setIsLoading(false);
      }
    }
    loadAnalytics();
    return () => {
      active = false;
    };
  }, [timezone]);

  const maxDailyVal = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(d.createdCount, d.completedCount))
  );

  const maxWeeklyVal = Math.max(
    1,
    ...weeklySeries.map((w) => Math.max(w.createdCount, w.completedCount))
  );

  const maxMonthlyVal = Math.max(
    1,
    ...monthlySeries.map((m) => Math.max(m.createdCount, m.completedCount))
  );

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-6xl space-y-6 pb-8"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/12 pb-5">
          <div>
            <div className="font-mono text-[11px] tracking-[0.2em] text-cyan-400 uppercase">
              Telemetry & Execution Metrics
            </div>
            <h1 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-bold tracking-wider text-white uppercase sm:text-3xl">
              <BarChart3 className="h-6 w-6 text-cyan-400" />
              <span>Productivity Analytics</span>
            </h1>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Real-time MongoDB task, daily planner, and reminder completion analytics ({timezone}).
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate('/reminders')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/15"
            >
              <BellRing className="h-3.5 w-3.5" /> Reminders
            </button>
            <button
              type="button"
              onClick={() => navigate('/planner')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
            >
              <CalendarDays className="h-3.5 w-3.5" /> Daily Planner
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
        )}

        {isLoading || !overview ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
          </div>
        ) : (
          <>
            {/* KPI Summary Grid */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="glass-panel rounded-2xl p-4">
                <div className="font-mono text-[10px] text-slate-400 uppercase">Total Tasks</div>
                <div className="mt-1 font-display text-2xl font-bold text-white">
                  {overview.totalTasks}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between font-mono text-[10px] text-emerald-300 uppercase">
                  <span>Completed</span>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </div>
                <div className="mt-1 font-display text-2xl font-bold text-emerald-300">
                  {overview.completedTasks}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between font-mono text-[10px] text-cyan-300 uppercase">
                  <span>Pending</span>
                  <Clock className="h-3.5 w-3.5" />
                </div>
                <div className="mt-1 font-display text-2xl font-bold text-cyan-300">
                  {overview.pendingTasks}
                </div>
              </div>

              <div className="glass-panel rounded-2xl border border-rose-400/25 p-4">
                <div className="font-mono text-[10px] text-rose-300 uppercase">Overdue</div>
                <div className="mt-1 font-display text-2xl font-bold text-rose-300">
                  {overview.overdueTasks}
                </div>
              </div>

              <div className="glass-panel rounded-2xl border border-cyan-400/25 p-4">
                <div className="flex items-center justify-between font-mono text-[10px] text-cyan-200 uppercase">
                  <span>Completion Rate</span>
                  <TrendingUp className="h-3.5 w-3.5" />
                </div>
                <div className="mt-1 font-display text-2xl font-bold text-white">
                  {overview.completionPercentage}%
                </div>
              </div>
            </div>

            {/* Daily Trend Chart + Priority Distribution */}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="glass-panel rounded-2xl border border-cyan-400/18 p-5 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wider text-white uppercase">
                    <Activity className="h-4 w-4 text-cyan-400" />
                    <span>Daily Productivity Trend (Last 14 Days)</span>
                  </h2>
                  <div className="flex items-center gap-4 font-mono text-[10px] text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-cyan-400" /> Completed
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-blue-600/70" /> Created
                    </span>
                  </div>
                </div>

                <div className="mt-5 flex h-44 items-end gap-1.5 border-b border-white/10 pb-2">
                  {dailySeries.map((day) => {
                    const compHeight = Math.round((day.completedCount / maxDailyVal) * 100);
                    const createdHeight = Math.round((day.createdCount / maxDailyVal) * 100);
                    return (
                      <div
                        key={day.dateKey}
                        className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1"
                        title={`${day.label}: ${day.completedCount} completed, ${day.createdCount} created`}
                      >
                        <div className="flex h-full w-full items-end justify-center gap-0.5">
                          <div
                            style={{ height: `${Math.max(day.createdCount > 0 ? 8 : 2, createdHeight)}%` }}
                            className="w-2 rounded-t bg-blue-600/55 transition-all group-hover:bg-blue-500"
                          />
                          <div
                            style={{ height: `${Math.max(day.completedCount > 0 ? 8 : 2, compHeight)}%` }}
                            className="w-2 rounded-t bg-cyan-400 shadow-[0_0_8px_rgba(0,229,255,0.4)] transition-all group-hover:bg-cyan-300"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-between font-mono text-[9px] text-slate-500">
                  <span>{dailySeries[0]?.label}</span>
                  <span>{dailySeries[Math.floor(dailySeries.length / 2)]?.label}</span>
                  <span>{dailySeries[dailySeries.length - 1]?.label}</span>
                </div>
              </div>

              {/* Priority Distribution + Today Snapshot */}
              <div className="space-y-4 lg:col-span-4">
                <div className="glass-panel rounded-2xl border border-cyan-400/18 p-5">
                  <h2 className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                    Priority Distribution
                  </h2>
                  <div className="mt-4 space-y-3">
                    {(overview.priorityDistribution || []).map((row) => {
                      const pct =
                        overview.totalTasks > 0
                          ? Math.round((row.total / overview.totalTasks) * 100)
                          : 0;
                      return (
                        <div key={row.priority}>
                          <div className="flex justify-between font-mono text-[11px] text-slate-300">
                            <span>{row.priority}</span>
                            <span>
                              {row.completed}/{row.total} done ({pct}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-900">
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full rounded-full ${PRIORITY_COLORS[row.priority] || 'bg-cyan-400'}`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="glass-panel rounded-2xl border border-white/10 p-4 font-mono text-xs text-slate-300">
                  <div className="text-[10px] text-cyan-400 uppercase">Today Planner & Reminders</div>
                  <div className="mt-2 flex justify-between">
                    <span>Planner Blocks Done:</span>
                    <span className="text-white">
                      {overview.todayPlanner.completedItems}/{overview.todayPlanner.totalItems}
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between">
                    <span>Active Reminders:</span>
                    <span className="text-cyan-300">{overview.reminders.active}</span>
                  </div>
                  <div className="mt-1 flex justify-between">
                    <span>Recurring Reminders:</span>
                    <span className="text-white">{overview.reminders.recurring}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Weekly & Monthly Productivity Grids */}
            <div className="grid gap-6 md:grid-cols-2">
              <div className="glass-panel rounded-2xl border border-cyan-400/15 p-5">
                <h2 className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                  Weekly Productivity
                </h2>
                {weeklySeries.length === 0 ? (
                  <p className="py-6 text-xs text-slate-500">No weekly task history yet.</p>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {weeklySeries.map((wk) => (
                      <div key={wk.weekKey} className="space-y-1">
                        <div className="flex justify-between font-mono text-[11px] text-slate-300">
                          <span>{wk.weekKey}</span>
                          <span>
                            {wk.completedCount} completed / {wk.createdCount} created
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-900">
                          <div
                            style={{ width: `${Math.round((wk.completedCount / maxWeeklyVal) * 100)}%` }}
                            className="h-full rounded-full bg-cyan-400"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="glass-panel rounded-2xl border border-cyan-400/15 p-5">
                <h2 className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                  Monthly Productivity
                </h2>
                <div className="mt-4 space-y-2.5">
                  {monthlySeries.map((mo) => (
                    <div key={mo.monthKey} className="space-y-1">
                      <div className="flex justify-between font-mono text-[11px] text-slate-300">
                        <span>{mo.label}</span>
                        <span>
                          {mo.completedCount} completed / {mo.createdCount} created
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-900">
                        <div
                          style={{ width: `${Math.round((mo.completedCount / maxMonthlyVal) * 100)}%` }}
                          className="h-full rounded-full bg-blue-400"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
