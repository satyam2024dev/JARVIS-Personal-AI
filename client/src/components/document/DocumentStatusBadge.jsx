import { AnimatePresence, motion } from 'framer-motion';

const STATUS_STYLE_MAP = {
  READY: 'border-[#10A37F]/40 bg-[#10A37F]/15 text-[#10A37F]',
  COMPLETE: 'border-[#10A37F]/40 bg-[#10A37F]/15 text-[#10A37F]',
  COMPLETED: 'border-[#10A37F]/40 bg-[#10A37F]/15 text-[#10A37F]',
  EXTRACTED: 'border-[#10A37F]/40 bg-[#10A37F]/15 text-[#10A37F]',
  HIGH: 'border-[#10A37F]/40 bg-[#10A37F]/15 text-[#10A37F]',
  MEDIUM: 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-amber-200',
  LOW: 'border-[#303030] bg-[#262626] text-[#A3A3A3]',
  URGENT: 'border-[#EF4444]/40 bg-[#EF4444]/20 text-red-200',
  PROCESSING: 'border-[#10A37F]/45 bg-[#10A37F]/20 text-[#10A37F]',
  PENDING: 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-amber-200',
  NEEDS_OCR: 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-amber-200',
  PARTIAL_OCR_NEEDED: 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-amber-200',
  PARTIAL: 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-amber-200',
  FAILED: 'border-[#EF4444]/40 bg-[#EF4444]/20 text-red-200',
  IDLE: 'border-[#303030] bg-[#262626] text-[#A3A3A3]',
  SKIPPED: 'border-[#303030] bg-[#262626] text-[#737373]',
};

export function DocumentStatusBadge({ value, prefix = '' }) {
  const normalized = String(value || 'IDLE').toUpperCase();
  const styles = STATUS_STYLE_MAP[normalized] || 'border-[#10A37F]/35 bg-[#10A37F]/12 text-[#10A37F]';

  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${styles}`}
    >
      {prefix ? `${prefix}: ${normalized}` : normalized}
    </span>
  );
}

export function PageReferenceChips({ pages = [], label = 'Pages' }) {
  const cleanPages = Array.isArray(pages)
    ? [...new Set(pages.map((p) => Number(p)).filter((p) => Number.isInteger(p) && p >= 1))].sort(
        (a, b) => a - b
      )
    : [];

  if (cleanPages.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="font-mono text-[10px] text-[#737373] uppercase">{label}:</span>
      {cleanPages.map((p) => (
        <span
          key={p}
          className="rounded border border-[#10A37F]/35 bg-[#10A37F]/12 px-1.5 py-0.5 font-mono text-[10px] text-[#10A37F]"
        >
          p.{p}
        </span>
      ))}
    </div>
  );
}

export function DocumentConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  isBusy = false,
  onCancel,
  onConfirm,
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#EF4444]/40 bg-[#1E1E1E] p-6">
            <h3 className="text-base font-semibold text-[#F5F5F5]">{title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">{description}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={onCancel}
                className="rounded-xl border border-[#303030] bg-[#262626] px-4 py-2 text-xs text-[#A3A3A3] transition hover:text-[#F5F5F5] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={onConfirm}
                className="rounded-xl bg-[#EF4444] px-4 py-2 text-xs font-medium text-white transition hover:bg-red-600 disabled:opacity-50"
              >
                {isBusy ? 'Processing...' : confirmLabel}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
