import { motion } from 'framer-motion';
import { ASSISTANT_STATES } from '../services/assistantConfig';

const BAR_COUNT = 21;
const BAR_FACTORS = Array.from({ length: BAR_COUNT }, (_, i) => {
  const center = (BAR_COUNT - 1) / 2;
  const dist = Math.abs(i - center) / center;
  return 1 - dist * 0.65;
});

export default function VoiceVisualizer({
  status = ASSISTANT_STATES.ONLINE,
  compact = false,
  className = '',
}) {
  const isListening = status === ASSISTANT_STATES.LISTENING;
  const isSpeaking = status === ASSISTANT_STATES.SPEAKING;
  const isThinking = status === ASSISTANT_STATES.THINKING;
  const isError = status === ASSISTANT_STATES.ERROR;

  const maxHeight = compact ? 24 : 38;

  return (
    <div
      className={`flex items-center justify-center gap-[3px] sm:gap-1 ${
        compact ? 'h-7' : 'h-11'
      } ${className}`}
      aria-label={`Audio visualizer: ${status.toLowerCase()}`}
    >
      {BAR_FACTORS.map((factor, idx) => {
        let animateProps;
        let transitionProps;

        if (isListening) {
          const peak = Math.max(8, Math.round(maxHeight * factor));
          animateProps = {
            height: [6, peak, Math.max(8, peak * 0.45), peak * 0.9, 6],
            opacity: [0.55, 1, 0.75, 0.95, 0.55],
          };
          transitionProps = {
            duration: 0.75 + (idx % 4) * 0.14,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: idx * 0.03,
          };
        } else if (isSpeaking) {
          const peak = Math.max(10, Math.round(maxHeight * 0.95 * factor));
          animateProps = {
            height: [5, peak * 0.85, 8, peak, 5],
            opacity: [0.6, 1, 0.65, 1, 0.6],
          };
          transitionProps = {
            duration: 0.62 + (idx % 3) * 0.12,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: Math.abs(idx - 10) * 0.035,
          };
        } else if (isThinking) {
          animateProps = {
            height: [4, Math.round(maxHeight * 0.48 * factor), 4],
            opacity: [0.3, 0.85, 0.3],
          };
          transitionProps = {
            duration: 1.1,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: idx * 0.045,
          };
        } else {
          animateProps = {
            height: [3, Math.round(4 + 4 * factor), 3],
            opacity: [0.28, 0.48, 0.28],
          };
          transitionProps = {
            duration: 2.6,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: idx * 0.05,
          };
        }

        return (
          <motion.span
            key={idx}
            className={`w-[2.5px] rounded-full sm:w-[3px] ${
              isError
                ? 'bg-gradient-to-t from-rose-600/80 to-rose-300/80'
                : isSpeaking
                  ? 'bg-gradient-to-t from-cyan-500 via-sky-300 to-emerald-300 shadow-[0_0_8px_rgba(0,229,255,0.45)]'
                  : isListening
                    ? 'bg-gradient-to-t from-blue-600 via-cyan-400 to-sky-200 shadow-[0_0_8px_rgba(56,189,248,0.5)]'
                    : 'bg-gradient-to-t from-blue-600/70 to-cyan-400/80'
            }`}
            animate={animateProps}
            transition={transitionProps}
          />
        );
      })}
    </div>
  );
}
