import { motion } from 'framer-motion';
import { ASSISTANT_STATES } from '../services/assistantConfig';

const STATE_CONFIG = {
  [ASSISTANT_STATES.ONLINE]: {
    label: 'ONLINE',
    sublabel: 'Systems Ready',
    dotClass: 'bg-cyan-400 shadow-[0_0_10px_#00e5ff]',
    ringClass: 'border-cyan-400/35 bg-cyan-500/10 text-cyan-300',
    pingColor: 'bg-cyan-400',
  },
  [ASSISTANT_STATES.LISTENING]: {
    label: 'LISTENING',
    sublabel: 'Mic Channel Active',
    dotClass: 'bg-sky-300 shadow-[0_0_12px_#38bdf8]',
    ringClass: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
    pingColor: 'bg-sky-300',
  },
  [ASSISTANT_STATES.THINKING]: {
    label: 'THINKING',
    sublabel: 'Processing Input',
    dotClass: 'bg-blue-400 shadow-[0_0_12px_#3b82f6]',
    ringClass: 'border-blue-400/50 bg-blue-500/15 text-blue-200',
    pingColor: 'bg-blue-400',
  },
  [ASSISTANT_STATES.SPEAKING]: {
    label: 'SPEAKING',
    sublabel: 'Transmitting Output',
    dotClass: 'bg-emerald-300 shadow-[0_0_12px_#6ee7b7]',
    ringClass: 'border-emerald-400/45 bg-emerald-500/12 text-emerald-200',
    pingColor: 'bg-emerald-300',
  },
  [ASSISTANT_STATES.ERROR]: {
    label: 'ERROR',
    sublabel: 'Voice Input Issue',
    dotClass: 'bg-rose-400 shadow-[0_0_12px_#fb7185]',
    ringClass: 'border-rose-400/45 bg-rose-500/12 text-rose-200',
    pingColor: 'bg-rose-400',
  },
};

export default function StatusIndicator({ status = ASSISTANT_STATES.ONLINE, compact = false }) {
  const cfg = STATE_CONFIG[status] || STATE_CONFIG[ASSISTANT_STATES.ONLINE];

  return (
    <motion.div
      layout
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px] tracking-[0.14em] uppercase backdrop-blur-md transition-colors ${cfg.ringClass}`}
      role="status"
      aria-live="polite"
    >
      <span className="relative flex h-2 w-2 items-center justify-center">
        <span
          className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${cfg.pingColor}`}
        />
        <span className={`relative inline-flex h-2 w-2 rounded-full ${cfg.dotClass}`} />
      </span>
      <span className="font-semibold">{cfg.label}</span>
      {!compact && (
        <span className="hidden border-l border-white/15 pl-2 text-[10px] tracking-wider text-slate-300/80 sm:inline">
          {cfg.sublabel}
        </span>
      )}
    </motion.div>
  );
}
