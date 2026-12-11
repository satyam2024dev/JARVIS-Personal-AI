import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Mic, MicOff, Send, Square, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useAssistant } from '../hooks/useAssistant';
import { ASSISTANT_STATES } from '../services/assistantConfig';
import VoiceVisualizer from './VoiceVisualizer';

export default function ChatInput() {
  const {
    status,
    chatInput,
    setChatInput,
    sendMessage,
    stopResponse,
    toggleListening,
    stopListening,
    stopSpeaking,
    isSpeakingAudio,
    liveTranscript,
    voiceError,
    voicePermissionDenied,
    voiceVisionNotice,
    clearVoiceVisionNotice,
    clearVoiceError,
    speechRecognitionSupported,
    settings,
  } = useAssistant();

  const textareaRef = useRef(null);

  const isListening = status === ASSISTANT_STATES.LISTENING;
  const isThinking = status === ASSISTANT_STATES.THINKING;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [chatInput]);

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (!chatInput.trim() || isThinking) return;
    const textToSend = chatInput;
    setChatInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    sendMessage(textToSend);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="shrink-0 border-t border-cyan-400/12 bg-[#040916]/85 px-3 py-3 backdrop-blur-xl sm:px-6 sm:py-4">
      <div className="mx-auto max-w-3xl">
        {voiceVisionNotice && (
          <div role="status" className="mb-2 rounded-xl border border-cyan-400/25 bg-cyan-500/8 px-3.5 py-2 text-xs text-cyan-100">
            <div className="flex items-start justify-between gap-3">
              <span>{voiceVisionNotice}</span>
              <button type="button" onClick={clearVoiceVisionNotice} aria-label="Dismiss camera voice status">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {/* Voice Error / Permission Banner */}
        <AnimatePresence>
          {voiceError && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              role="alert"
              className="mb-2.5 flex items-start justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div>
                  <div>{voiceError}</div>
                  {voicePermissionDenied && (
                    <div className="mt-1 font-mono text-[10px] text-rose-300/90">
                      Tip: Microphone audio stays strictly in your browser and is never sent to the
                      server.
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={clearVoiceError}
                className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20 hover:text-white"
                aria-label="Dismiss voice notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Live Listening & Transcript Banner */}
        <AnimatePresence>
          {isListening && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mb-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/40 bg-sky-500/12 px-3.5 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-sky-300 shadow-[0_0_12px_#38bdf8]" />
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10px] tracking-wider text-sky-300 uppercase">
                    Listening ({settings.recognitionLang || 'en-IN'})
                    {settings.autoSubmitVoice ? ' · Auto-Send On' : ' · Draft Mode'}
                  </div>
                  <div className="truncate text-xs text-slate-100">
                    {liveTranscript || 'Speak clearly into your microphone...'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <VoiceVisualizer status={status} compact />
                <button
                  type="button"
                  onClick={stopListening}
                  className="rounded-lg border border-sky-300/40 bg-sky-500/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-sky-100 hover:bg-sky-500/30"
                >
                  Stop Mic
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Spoken Audio Banner */}
        <AnimatePresence>
          {isSpeakingAudio && !isListening && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2"
            >
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4 animate-pulse text-emerald-300" />
                <span className="font-mono text-xs text-emerald-200">
                  {settings.assistantName} is speaking response...
                </span>
              </div>
              <div className="flex items-center gap-2">
                <VoiceVisualizer status={ASSISTANT_STATES.SPEAKING} compact />
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/45 bg-rose-500/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-rose-100 hover:bg-rose-500/35"
                >
                  <VolumeX className="h-3 w-3" />
                  Stop Speaking
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Input Console */}
        <form
          onSubmit={handleSubmit}
          className="glass-panel flex min-w-0 items-end gap-2 rounded-2xl border-cyan-400/25 p-2 transition focus-within:border-cyan-400/55 focus-within:shadow-[0_0_26px_-6px_rgba(0,229,255,0.3)]"
        >
          {/* Voice Activation Button */}
          <button
            type="button"
            onClick={toggleListening}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
              isListening
                ? 'border-sky-300/70 bg-sky-500/25 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.4)]'
                : !speechRecognitionSupported
                  ? 'border-white/10 bg-slate-900/50 text-slate-500 hover:border-amber-400/40 hover:text-amber-200'
                  : 'border-white/10 bg-slate-900/70 text-slate-300 hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200'
            }`}
            aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
            title={
              !speechRecognitionSupported
                ? 'Speech recognition unsupported in this browser'
                : isListening
                  ? 'Stop listening'
                  : `Speak command (${settings.recognitionLang || 'en-IN'})`
            }
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Transmit command to ${settings.assistantName}...`}
            className="jarvis-scroll max-h-[150px] min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />

          {/* Stop Speaking Button */}
          {isSpeakingAudio && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 transition hover:border-amber-300/70 hover:bg-amber-500/25"
              aria-label="Stop speaking"
              title="Stop spoken response"
            >
              <VolumeX className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Mute</span>
            </button>
          )}

          {/* Stop Generation / Listening Button */}
          {(isThinking || isListening) && (
            <button
              type="button"
              onClick={isListening ? stopListening : stopResponse}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-500/15 px-3 text-xs font-semibold text-rose-200 transition hover:border-rose-300/70 hover:bg-rose-500/25"
              aria-label={isListening ? 'Stop listening' : 'Stop response'}
              title={isListening ? 'Stop listening' : 'Stop AI generation'}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span className="hidden sm:inline">Stop</span>
            </button>
          )}

          {/* Send Message Button */}
          <button
            type="submit"
            disabled={!chatInput.trim() || isThinking}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-cyan-400/45 bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(0,229,255,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>

        <div className="mt-1.5 flex items-center justify-between px-1 font-mono text-[10px] text-slate-500">
          <span>Enter to send · Shift+Enter for new line</span>
          <span className="hidden sm:inline">
            {settings.voiceResponsesEnabled ? 'Voice Output: On' : 'Voice Output: Muted'} ·{' '}
            {settings.recognitionLang || 'en-IN'}
          </span>
        </div>
      </div>
    </div>
  );
}
