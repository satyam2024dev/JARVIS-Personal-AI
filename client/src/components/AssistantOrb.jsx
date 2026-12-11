import { motion } from 'framer-motion';
import { ASSISTANT_STATES } from '../services/assistantConfig';

const SIZE_MAP = {
  sm: { box: 'w-14 h-14', core: 'w-5 h-5', label: false },
  md: { box: 'w-32 h-32', core: 'w-11 h-11', label: false },
  lg: {
    box: 'w-44 h-44 sm:w-52 sm:h-52 lg:w-56 lg:h-56',
    core: 'w-16 h-16 sm:w-20 sm:h-20',
    label: true,
  },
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

  const outerSpinDuration = isThinking ? 4.5 : isListening ? 9 : 18;
  const innerSpinDuration = isThinking ? 3 : isSpeaking ? 6 : 12;

  const coreScale = isSpeaking
    ? [1, 1.16, 0.96, 1.12, 1]
    : isListening
      ? [1, 1.12, 1]
      : isThinking
        ? [0.95, 1.08, 0.95]
        : [1, 1.04, 1];

  const coreDuration = isSpeaking ? 0.9 : isListening ? 1.2 : isThinking ? 1.0 : 3.4;

  const ringStroke = isError
    ? '#fb7185'
    : isSpeaking
      ? '#67e8f9'
      : isThinking
        ? '#60a5fa'
        : isListening
          ? '#38bdf8'
          : '#00e5ff';

  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`group relative flex items-center justify-center rounded-full select-none focus:outline-none ${
        onClick ? 'cursor-pointer' : ''
      } ${dims.box}`}
      aria-label={onClick ? `Toggle ${assistantName} voice activation` : `${assistantName} core`}
    >
      {/* Ambient Radial Aura */}
      <motion.div
        className="pointer-events-none absolute -inset-4 rounded-full blur-2xl"
        style={{
          background:
            'radial-gradient(circle, rgba(0,229,255,0.28) 0%, rgba(37,99,235,0.14) 48%, transparent 72%)',
        }}
        animate={{
          opacity: isListening || isSpeaking ? [0.55, 0.95, 0.55] : isThinking ? [0.45, 0.85, 0.45] : [0.35, 0.55, 0.35],
          scale: isListening || isSpeaking ? [0.96, 1.08, 0.96] : [0.98, 1.03, 0.98],
        }}
        transition={{
          duration: isSpeaking ? 1.1 : isListening ? 1.5 : 3.6,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      />

      {/* Reactive Pulse Ripple on Listening / Speaking */}
      {(isListening || isSpeaking) && (
        <motion.div
          className="pointer-events-none absolute inset-0 rounded-full border border-cyan-400/50"
          initial={{ scale: 0.85, opacity: 0.8 }}
          animate={{ scale: 1.28, opacity: 0 }}
          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeOut' }}
        />
      )}

      {/* Outer Holographic Ring */}
      <motion.svg
        viewBox="0 0 200 200"
        className="pointer-events-none absolute inset-0 h-full w-full"
        animate={{ rotate: 360 }}
        transition={{ duration: outerSpinDuration, repeat: Infinity, ease: 'linear' }}
      >
        <defs>
          <linearGradient id={`ringGrad-${size}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={ringStroke} stopOpacity="0.9" />
            <stop offset="50%" stopColor="#2563eb" stopOpacity="0.3" />
            <stop offset="100%" stopColor={ringStroke} stopOpacity="0.85" />
          </linearGradient>
        </defs>

        <circle
          cx="100"
          cy="100"
          r="94"
          fill="none"
          stroke={`url(#ringGrad-${size})`}
          strokeWidth={size === 'sm' ? '2.5' : '1.4'}
          strokeDasharray={avatarStyle === 'quantum-halo' ? '24 10 8 10' : '42 12 10 12'}
          strokeLinecap="round"
        />

        {avatarStyle !== 'quantum-halo' && (
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke={ringStroke}
            strokeOpacity="0.22"
            strokeWidth="1"
            strokeDasharray="3 6"
          />
        )}
      </motion.svg>

      {/* Counter-Rotating Mid Ring */}
      <motion.svg
        viewBox="0 0 200 200"
        className="pointer-events-none absolute inset-[10%] h-[80%] w-[80%]"
        animate={{ rotate: -360 }}
        transition={{ duration: innerSpinDuration, repeat: Infinity, ease: 'linear' }}
      >
        <circle
          cx="100"
          cy="100"
          r="86"
          fill="none"
          stroke={ringStroke}
          strokeOpacity="0.6"
          strokeWidth={avatarStyle === 'arc-reactor' ? '3' : '2'}
          strokeDasharray={
            avatarStyle === 'arc-reactor'
              ? '18 14'
              : avatarStyle === 'neural-sphere'
                ? '55 25'
                : '80 40'
          }
          strokeLinecap="round"
        />
        <circle
          cx="100"
          cy="100"
          r="70"
          fill="none"
          stroke="#38bdf8"
          strokeOpacity="0.32"
          strokeWidth="1.5"
          strokeDasharray="10 10"
        />
      </motion.svg>

      {/* Inner Segmented Ring for Arc Reactor Style */}
      {avatarStyle === 'arc-reactor' && (
        <motion.svg
          viewBox="0 0 200 200"
          className="pointer-events-none absolute inset-[22%] h-[56%] w-[56%]"
          animate={{ rotate: 360 }}
          transition={{ duration: outerSpinDuration * 0.8, repeat: Infinity, ease: 'linear' }}
        >
          <circle
            cx="100"
            cy="100"
            r="78"
            fill="none"
            stroke="#00e5ff"
            strokeOpacity="0.45"
            strokeWidth="4"
            strokeDasharray="12 18"
          />
        </motion.svg>
      )}

      {/* Glowing Plasma Core */}
      <motion.div
        className={`relative flex items-center justify-center rounded-full border border-cyan-200/50 shadow-[0_0_32px_rgba(0,229,255,0.65),inset_0_0_18px_rgba(255,255,255,0.35)] ${dims.core}`}
        style={{
          background:
            avatarStyle === 'neural-sphere'
              ? 'radial-gradient(circle at 35% 35%, #e0f2fe 0%, #38bdf8 40%, #1d4ed8 85%, #09152f 100%)'
              : 'radial-gradient(circle at 35% 35%, #ecfeff 0%, #00e5ff 42%, #0284c7 82%, #081226 100%)',
        }}
        animate={{
          scale: coreScale,
          boxShadow: isSpeaking
            ? [
                '0 0 24px rgba(0,229,255,0.55), inset 0 0 14px rgba(255,255,255,0.35)',
                '0 0 48px rgba(56,189,248,0.9), inset 0 0 24px rgba(255,255,255,0.55)',
                '0 0 24px rgba(0,229,255,0.55), inset 0 0 14px rgba(255,255,255,0.35)',
              ]
            : undefined,
        }}
        transition={{
          duration: coreDuration,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        <div className="h-[38%] w-[38%] rounded-full bg-white/80 blur-[1px]" />
      </motion.div>

      {/* Subtle Core Status Telemetry Label on Hero Size */}
      {dims.label && (
        <span className="pointer-events-none absolute -bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-cyan-400/25 bg-[#070f20]/90 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.2em] text-cyan-300 uppercase shadow-lg">
          {status}
        </span>
      )}
    </Tag>
  );
}
