import { AnimatePresence, motion } from 'framer-motion';

const STATUS_STYLE_MAP = {
  READY: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  COMPLETE: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  COMPLETED: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  EXTRACTED: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
  HIGH: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  MEDIUM: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  LOW: 'border-slate-400/35 bg-slate-500/15 text-slate-300',
  URGENT: 'border-rose-400/40 bg-rose-500/20 text-rose-200',
  PROCESSING: 'border-cyan-400/40 bg-cyan-500/20 text-cyan-200',
  PENDING: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  NEEDS_OCR: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  PARTIAL_OCR_NEEDED: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  PARTIAL: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  FAILED: 'border-rose-400/40 bg-rose-500/20 text-rose-200',
  IDLE: 'border-white/15 bg-slate-900/80 text-slate-400',
  SKIPPED: 'border-white/15 bg-slate-900/70 text-slate-400',
};

export function DocumentStatusBadge({ value, prefix = '' }) {
  const normalized = String(value || 'IDLE').toUpperCase();
  const styles = STATUS_STYLE_MAP[normalized] || 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200';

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
      <span className="font-mono text-[10px] text-slate-400 uppercase">{label}:</span>
      {cleanPages.map((p) => (
        <span
          key={p}
          className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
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
          <div className="glass-panel w-full max-w-sm rounded-2xl border border-rose-400/40 p-6">
            <h3 className="font-display text-base font-bold text-white uppercase">{title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{description}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={onCancel}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs text-slate-300 transition hover:bg-white/5 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={onConfirm}
                className="rounded-xl border border-rose-400/50 bg-rose-500/25 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35 disabled:opacity-50"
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
