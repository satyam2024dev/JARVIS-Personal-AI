import { ASSISTANT_STATES } from '../services/assistantConfig';

const BAR_FACTORS = [0.45, 0.72, 0.92, 0.65, 1.0, 0.8, 0.55, 0.9, 0.7, 0.5, 0.85, 0.6, 0.42];

export default function VoiceVisualizer({
  status = ASSISTANT_STATES.ONLINE,
  compact = false,
  className = '',
}) {
  const isListening = status === ASSISTANT_STATES.LISTENING;
  const isSpeaking = status === ASSISTANT_STATES.SPEAKING;
  const isThinking = status === ASSISTANT_STATES.THINKING;
  const isError = status === ASSISTANT_STATES.ERROR;
  const isActive = isListening || isSpeaking || isThinking;

  const maxHeight = compact ? 18 : 26;

  return (
    <div
      className={`flex items-center justify-center gap-[3px] ${compact ? 'h-5' : 'h-7'} ${className}`}
      aria-label={`Audio visualizer: ${status.toLowerCase()}`}
    >
      {BAR_FACTORS.map((factor, idx) => {
        const heightPx = isActive
          ? Math.max(6, Math.round(maxHeight * factor))
          : Math.max(4, Math.round(7 * factor));
        const barColor = isError
          ? 'bg-[#EF4444]'
          : isListening
            ? 'bg-sky-400'
            : isThinking
              ? 'bg-[#F59E0B]'
              : isSpeaking
                ? 'bg-[#10A37F]'
                : 'bg-[#404040]';

        return (
          <span
            key={idx}
            className={`w-[2.5px] rounded-full transition-colors duration-200 ${barColor} ${
              isActive ? 'animate-voice-bar' : 'opacity-65'
            }`}
            style={{
              height: `${heightPx}px`,
              animationDelay: isActive ? `${idx * 65}ms` : undefined,
              animationDuration: isSpeaking ? '680ms' : isListening ? '760ms' : '1100ms',
            }}
          />
        );
      })}
    </div>
  );
}
