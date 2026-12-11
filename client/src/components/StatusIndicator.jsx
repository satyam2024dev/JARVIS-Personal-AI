import { ASSISTANT_STATES } from '../services/assistantConfig';

const STATE_CONFIG = {
  [ASSISTANT_STATES.ONLINE]: {
    label: 'ONLINE',
    sublabel: 'Ready',
    dotClass: 'bg-[#10A37F]',
    ringClass: 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3]',
  },
  [ASSISTANT_STATES.LISTENING]: {
    label: 'LISTENING',
    sublabel: 'Mic active',
    dotClass: 'bg-sky-400 animate-pulse',
    ringClass: 'border-sky-400/40 bg-sky-500/10 text-sky-200',
  },
  [ASSISTANT_STATES.THINKING]: {
    label: 'THINKING',
    sublabel: 'Processing',
    dotClass: 'bg-[#F59E0B] animate-pulse',
    ringClass: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
  },
  [ASSISTANT_STATES.SPEAKING]: {
    label: 'SPEAKING',
    sublabel: 'Speaking aloud',
    dotClass: 'bg-[#10A37F] animate-pulse',
    ringClass: 'border-[#10A37F]/50 bg-[#10A37F]/12 text-[#10A37F]',
  },
  [ASSISTANT_STATES.ERROR]: {
    label: 'ERROR',
    sublabel: 'Voice issue',
    dotClass: 'bg-[#EF4444]',
    ringClass: 'border-[#EF4444]/45 bg-[#EF4444]/10 text-[#EF4444]',
  },
};

export default function StatusIndicator({ status = ASSISTANT_STATES.ONLINE, compact = false }) {
  const cfg = STATE_CONFIG[status] || STATE_CONFIG[ASSISTANT_STATES.ONLINE];

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${cfg.ringClass}`}
      role="status"
      aria-live="polite"
    >
      <span className={`inline-flex h-2 w-2 rounded-full ${cfg.dotClass}`} />
      <span className="font-mono tracking-wide uppercase">{cfg.label}</span>
      {!compact && (
        <span className="hidden border-l border-[#303030] pl-2 text-[#A3A3A3] sm:inline">
          {cfg.sublabel}
        </span>
      )}
    </div>
  );
}
