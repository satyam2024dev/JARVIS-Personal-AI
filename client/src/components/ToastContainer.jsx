import { Bell, X } from 'lucide-react';
import { useAssistant } from '../hooks/useAssistant';

export default function ToastContainer() {
  const { toasts, dismissToast } = useAssistant();

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2 sm:right-6 sm:bottom-6">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[#303030] bg-[#1E1E1E] p-3.5 shadow-xl"
        >
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#262626] text-[#10A37F]">
            <Bell className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded bg-[#262626] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#A3A3A3] uppercase">
                {toast.category}
              </span>
              <span className="truncate text-xs font-semibold text-[#F5F5F5]">{toast.title}</span>
            </div>
            {toast.message && (
              <p className="mt-1 line-clamp-2 text-xs text-[#A3A3A3]">{toast.message}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Close notification toast"
            className="rounded-lg p-1 text-[#737373] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
