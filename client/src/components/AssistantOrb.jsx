import { ASSISTANT_STATES } from '../services/assistantConfig';

const SIZE_MAP = {
  sm: { box: 'h-9 w-9', core: 'h-3.5 w-3.5', ring: 'border-[1.5px]' },
  md: { box: 'h-16 w-16', core: 'h-6 w-6', ring: 'border-2' },
  lg: { box: 'h-24 w-24 sm:h-28 sm:w-28', core: 'h-9 w-9 sm:h-11 sm:w-11', ring: 'border-2' },
};

export default function AssistantOrb({
  status = ASSISTANT_STATES.ONLINE,
  avatarStyle = 'arc-reactor',
  size = 'lg',
  onClick,
  assistantName = 'J.A.R.V.I.S.',
}) {
  const dims = SIZE_MAP[size] || SIZE_MAP.lg;

  const isListening = status === ASSISTANT_STATES.LISTENING;
  const isThinking = status === ASSISTANT_STATES.THINKING;
  const isSpeaking = status === ASSISTANT_STATES.SPEAKING;
  const isError = status === ASSISTANT_STATES.ERROR;

  const auraStyle = isError
    ? 'radial-gradient(circle, rgba(239,68,68,0.22) 0%, transparent 72%)'
    : isListening
      ? 'radial-gradient(circle, rgba(56,189,248,0.24) 0%, rgba(16,163,127,0.12) 48%, transparent 74%)'
      : isThinking
        ? 'radial-gradient(circle, rgba(245,158,11,0.2) 0%, rgba(16,163,127,0.12) 50%, transparent 74%)'
        : 'radial-gradient(circle, rgba(16,163,127,0.24) 0%, rgba(45,212,191,0.1) 52%, transparent 74%)';

  const ringBorder = isError
    ? 'border-[#EF4444]/60'
    : isListening
      ? 'border-sky-400/70'
      : isThinking
        ? 'border-[#F59E0B]/65'
        : isSpeaking
          ? 'border-[#10A37F]/80'
          : 'border-[#10A37F]/40';

  const coreTone = isError
    ? 'bg-[#EF4444]'
    : isListening
      ? 'bg-sky-400'
      : isThinking
        ? 'bg-[#F59E0B]'
        : 'bg-[#10A37F]';

  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`group relative flex items-center justify-center rounded-full bg-[#1E1E1E] border border-[#303030] transition-transform duration-200 select-none ${
        onClick ? 'cursor-pointer hover:scale-[1.03] active:scale-[0.98]' : ''
      } ${dims.box}`}
      aria-label={onClick ? `Toggle ${assistantName} voice activation` : `${assistantName} core`}
      title={onClick ? `Activate ${assistantName} voice` : undefined}
    >
      {/* Subtle Ambient Emerald/Cyan Halo */}
      <span
        className={`pointer-events-none absolute -inset-3 rounded-full blur-xl transition-opacity ${
          isListening || isSpeaking ? 'animate-orb-breathe opacity-95' : 'opacity-65'
        }`}
        style={{ background: auraStyle }}
      />

      {/* Active Wave Ripple (Listening / Speaking) */}
      {(isListening || isSpeaking) && (
        <span
          className={`animate-orb-wave pointer-events-none absolute inset-0 rounded-full border ${
            isListening ? 'border-sky-400/50' : 'border-[#10A37F]/60'
          }`}
        />
      )}

      {/* Rotating Accent Ring */}
      <span
        className={`pointer-events-none absolute inset-1.5 rounded-full ${dims.ring} border-dashed ${ringBorder} ${
          isThinking
            ? 'animate-orb-spin-fast'
            : avatarStyle === 'quantum-halo'
              ? 'animate-orb-spin-reverse'
              : 'animate-orb-spin'
        }`}
      />

      {/* Inner Precision Ring */}
      {avatarStyle !== 'quantum-halo' && (
        <span
          className={`pointer-events-none absolute inset-3 rounded-full border border-white/10 ${
            isSpeaking || isListening ? 'animate-orb-breathe' : ''
          }`}
        />
      )}

      {/* Refined Core Node */}
      <span
        className={`relative rounded-full shadow-sm transition-colors duration-200 ${dims.core} ${coreTone} ${
          isSpeaking || isListening ? 'animate-orb-breathe' : 'animate-orb-float'
        }`}
      />
    </Tag>
  );
}
