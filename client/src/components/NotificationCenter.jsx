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
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition ${
          isOpen
            ? 'border-[#10A37F]/60 bg-[#262626] text-[#10A37F]'
            : 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]'
        }`}
        aria-label="Open Notification Center"
        title="Notifications"
      >
        <Bell className="h-4 w-4" />
        {unreadNotificationCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#10A37F] px-1 font-mono text-[9px] font-semibold text-white">
            {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />
          <div className="fixed top-16 right-3 z-50 flex max-h-[75vh] w-[calc(100vw-1.5rem)] max-w-md flex-col overflow-hidden rounded-2xl border border-[#303030] bg-[#1E1E1E] shadow-2xl sm:absolute sm:top-11 sm:right-0 sm:w-96">
            <div className="flex items-center justify-between border-b border-[#303030] px-4 py-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#10A37F]" />
                <span className="text-xs font-semibold text-[#F5F5F5]">Notifications</span>
                {unreadNotificationCount > 0 && (
                  <span className="rounded-full bg-[#262626] px-2 py-0.5 font-mono text-[10px] text-[#A3A3A3]">
                    {unreadNotificationCount} unread
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {unreadNotificationCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#303030] bg-[#262626] px-2 py-1 text-[11px] text-[#F5F5F5] hover:border-[#10A37F]"
                    title="Mark all as read"
                  >
                    <CheckCheck className="h-3 w-3 text-[#10A37F]" />
                    <span>Read all</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="rounded-lg p-1 text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]"
                  aria-label="Close Notification Center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="jarvis-scroll flex-1 overflow-y-auto p-3">
              {isLoadingNotifications ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-[#10A37F]" />
                </div>
              ) : notifications.length === 0 ? (
                <div className="py-10 text-center">
                  <Bell className="mx-auto h-6 w-6 text-[#737373]" />
                  <p className="mt-2 text-xs text-[#A3A3A3]">
                    No notifications yet. Due reminders and updates will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className={`rounded-xl border p-3 transition ${
                        notif.isRead
                          ? 'border-[#303030] bg-[#171717]/60 opacity-75'
                          : 'border-[#10A37F]/35 bg-[#262626]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-[#171717] px-1.5 py-0.5 font-mono text-[9px] text-[#A3A3A3] uppercase">
                              {notif.category}
                            </span>
                            <span className="truncate text-xs font-semibold text-[#F5F5F5]">
                              {notif.title}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#A3A3A3]">
                            {notif.message}
                          </p>
                          <div className="mt-1.5 font-mono text-[10px] text-[#737373]">
                            {formatDateTime(notif.createdAt)}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {!notif.isRead && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(notif.id)}
                              className="rounded-lg p-1 text-[#10A37F] transition hover:bg-[#171717]"
                              title="Mark as read"
                              aria-label="Mark notification as read"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteNotification(notif.id)}
                            className="rounded-lg p-1 text-[#737373] transition hover:bg-[#EF4444]/15 hover:text-[#EF4444]"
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
          </div>
        </>
      )}
    </div>
  );
}
