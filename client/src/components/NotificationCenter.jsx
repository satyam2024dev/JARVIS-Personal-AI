import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Check, CheckCheck, Loader2, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useAssistant } from '../hooks/useAssistant';
import { formatDateTime } from '../utils/dateFormatter';

export default function NotificationCenter() {
  const {
    notifications,
    unreadNotificationCount,
    isLoadingNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useAssistant();

  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition ${
          isOpen
            ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 shadow-[0_0_16px_rgba(0,229,255,0.25)]'
            : 'border-white/10 bg-slate-900/60 text-slate-300 hover:border-cyan-400/35 hover:bg-cyan-500/10 hover:text-cyan-200'
        }`}
        aria-label="Open Notification Center"
        title="Notification Center"
      >
        <Bell className="h-4 w-4" />
        {unreadNotificationCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-cyan-400 px-1 font-mono text-[9px] font-bold text-slate-950 shadow-[0_0_10px_#00e5ff]">
            {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setIsOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.16 }}
              className="glass-panel fixed top-16 right-3 z-50 flex max-h-[75vh] w-[calc(100vw-1.5rem)] max-w-md flex-col overflow-hidden rounded-2xl border border-cyan-400/30 bg-[#050b1d]/95 shadow-2xl sm:absolute sm:top-11 sm:right-0 sm:w-96"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-cyan-400/15 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-cyan-400" />
                  <span className="font-display text-xs font-bold tracking-wider text-white uppercase">
                    Notification Center
                  </span>
                  {unreadNotificationCount > 0 && (
                    <span className="rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] text-cyan-200">
                      {unreadNotificationCount} unread
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {unreadNotificationCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2 py-1 font-mono text-[10px] text-cyan-200 hover:bg-cyan-500/20"
                      title="Mark all as read"
                    >
                      <CheckCheck className="h-3 w-3" />
                      <span>Read All</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    aria-label="Close Notification Center"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Notification List */}
              <div className="jarvis-scroll flex-1 overflow-y-auto p-3">
                {isLoadingNotifications ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                  </div>
                ) : notifications.length === 0 ? (
                  <div className="py-10 text-center">
                    <Bell className="mx-auto h-7 w-7 text-slate-600" />
                    <p className="mt-2 text-xs text-slate-400">
                      No alerts yet. Due reminders and proactive updates will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {notifications.map((notif) => (
                      <div
                        key={notif.id}
                        className={`rounded-xl border p-3 transition ${
                          notif.isRead
                            ? 'border-white/8 bg-slate-950/50 opacity-75'
                            : 'border-cyan-400/35 bg-cyan-500/8'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded border border-cyan-400/25 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] text-cyan-300 uppercase">
                                {notif.category}
                              </span>
                              <span className="truncate text-xs font-semibold text-white">
                                {notif.title}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-300">
                              {notif.message}
                            </p>
                            <div className="mt-1.5 font-mono text-[10px] text-slate-500">
                              {formatDateTime(notif.createdAt)}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {!notif.isRead && (
                              <button
                                type="button"
                                onClick={() => markNotificationRead(notif.id)}
                                className="rounded-lg p-1 text-cyan-300 transition hover:bg-cyan-500/20"
                                title="Mark as read"
                                aria-label="Mark notification as read"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteNotification(notif.id)}
                              className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                              title="Delete notification"
                              aria-label="Delete notification"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
