import { Loader2, X } from 'lucide-react';

export function LoadingIndicator({ label = 'Loading...', size = 'md', className = '' }) {
  const iconCls = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-7 w-7' : 'h-5 w-5';
  return (
    <div className={`flex flex-col items-center justify-center gap-2.5 text-center ${className}`}>
      <Loader2 className={`${iconCls} animate-spin text-[#10A37F]`} />
      {label && <span className="text-xs font-medium text-[#A3A3A3]">{label}</span>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className = '' }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-[#303030] bg-[#1E1E1E] px-6 py-12 text-center ${className}`}
    >
      {Icon && (
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#A3A3A3]">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <h2 className="mt-4 text-base font-semibold text-[#F5F5F5]">{title}</h2>
      {description && <p className="mt-1.5 max-w-md text-sm text-[#A3A3A3]">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SettingsSection({ title, description, icon: Icon, action, children }) {
  return (
    <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {Icon && (
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#262626] text-[#10A37F]">
              <Icon className="h-4 w-4" />
            </div>
          )}
          <div>
            <h2 className="text-base font-semibold text-[#F5F5F5]">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-[#A3A3A3]">{description}</p>}
          </div>
        </div>
        {action && <div>{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function Modal({ open, onClose, title, children, ariaLabel }) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#F5F5F5]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[#A3A3A3] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
