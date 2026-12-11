import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Bot, Brain, Check, CheckCircle2, Loader2, Sparkles, Terminal, Trash2, VolumeX, Wrench, X, XCircle } from 'lucide-react';
import { useAssistant } from '../hooks/useAssistant';
import { useAuth } from '../hooks/useAuth';
import { useAutoScroll } from '../hooks/useAutoScroll';
import { ASSISTANT_STATES } from '../services/assistantConfig';
import AssistantOrb from './AssistantOrb';
import ChatMessage from './ChatMessage';
import StatusIndicator from './StatusIndicator';
import VoiceVisualizer from './VoiceVisualizer';

const QUICK_PROMPTS = [
  'What time is it right now?',
  'Calculate 1250 multiplied by 18 percent',
  'What is the weather in Mumbai?',
  'Show my pending tasks',
];

function ToolExecutionStatus({ toolCalls }) {
  if (!toolCalls || toolCalls.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      className="flex items-start gap-3"
    >
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/12 text-cyan-300">
        <Wrench className="h-4 w-4" />
      </div>
      <div className="glass-panel-subtle flex max-w-xl flex-col gap-2 rounded-2xl rounded-tl-sm border-cyan-400/25 px-4 py-3">
        {toolCalls.map((tool) => (
          <div key={tool.callId} className="flex items-center gap-2.5 text-xs">
            {tool.status === 'running' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-300" />
            ) : tool.status === 'completed' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            ) : (
              <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
            )}
            <div className="min-w-0">
              <span className="font-mono text-cyan-200">
                {tool.status === 'running' ? tool.statusText : tool.summary || tool.statusText}
              </span>
              {tool.status === 'error' && tool.error && (
                <div className="font-mono text-[11px] text-rose-300">{tool.error}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

function ThinkingIndicator({ assistantName }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      className="flex items-start gap-3"
    >
      <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/12 text-cyan-300">
        <Bot className="h-4 w-4" />
      </div>
      <div className="glass-panel-subtle flex items-center gap-3 rounded-2xl rounded-tl-sm border-cyan-400/20 px-4 py-3">
        <span className="font-mono text-xs tracking-wider text-cyan-300">
          {assistantName} is thinking
        </span>
        <span className="flex items-center gap-1">
          {[0, 1, 2].map((dot) => (
            <motion.span
              key={dot}
              className="h-1.5 w-1.5 rounded-full bg-cyan-400"
              animate={{ opacity: [0.25, 1, 0.25], y: [0, -3, 0] }}
              transition={{ duration: 0.9, repeat: Infinity, delay: dot * 0.16 }}
            />
          ))}
        </span>
      </div>
    </motion.div>
  );
}

function ChatErrorBanner({ error, onDismiss }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="mx-auto mt-3 flex w-full max-w-3xl items-start justify-between gap-3 rounded-xl border border-rose-400/35 bg-rose-500/12 px-4 py-2.5 text-xs text-rose-200"
    >
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
        <span>{error}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="rounded p-0.5 text-rose-300 transition hover:bg-rose-500/20 hover:text-white"
        aria-label="Dismiss error"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default function ChatWindow() {
  const { user } = useAuth();
  const {
    settings,
    status,
    activeMessages,
    activeToolCalls,
    pendingMemorySuggestions,
    approveMemorySuggestion,
    dismissMemorySuggestion,
    isLoadingConversation,
    isSpeakingAudio,
    stopSpeaking,
    chatError,
    setChatError,
    sendMessage,
    toggleListening,
    clearCurrentConversation,
  } = useAssistant();

  const isThinking = status === ASSISTANT_STATES.THINKING;
  const lastContentLen = activeMessages[activeMessages.length - 1]?.content?.length || 0;
  const { containerRef, bottomRef } = useAutoScroll([
    activeMessages.length,
    activeToolCalls.length,
    lastContentLen,
    isThinking,
  ]);

  if (isLoadingConversation) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
        <p className="font-mono text-xs tracking-wider text-slate-400 uppercase">
          Loading Transmission Log...
        </p>
      </div>
    );
  }

  const hasMessages = activeMessages.length > 0;

  if (!hasMessages) {
    return (
      <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-6 sm:py-6">
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="flex w-full flex-col items-center text-center"
          >
            {/* Heading & Welcome */}
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3 py-1 font-mono text-[11px] tracking-[0.18em] text-cyan-300 uppercase">
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>Gemini AI Core · Online</span>
            </div>

            <h1 className="mt-1.5 max-w-full break-words font-display text-3xl font-bold tracking-[0.18em] text-white uppercase sm:text-5xl">
              {settings.assistantName}
            </h1>

            <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-300 sm:text-base">
              Good evening, {user?.name || settings.operatorName}. How may I assist you today?
            </p>

            {/* Central Animated AI Orb */}
            <div className="mx-auto my-6 flex items-center justify-center sm:my-7">
              <AssistantOrb
                status={status}
                avatarStyle={settings.avatarStyle}
                size="lg"
                onClick={toggleListening}
                assistantName={settings.assistantName}
              />
            </div>

            {/* Live Status + Voice Visualizer */}
            <div className="flex flex-col items-center gap-3">
              <StatusIndicator status={status} />
              <VoiceVisualizer status={status} />
            </div>

            <ChatErrorBanner error={chatError} onDismiss={() => setChatError('')} />

            {/* Quick Start Prompts */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-cyan-400/20 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300 transition hover:border-cyan-400/50 hover:bg-cyan-500/12 hover:text-cyan-100"
                >
                  <Terminal className="h-3 w-3 shrink-0 text-cyan-400" />
                  <span className="truncate">{prompt}</span>
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Compact Docked HUD Bar During Active Chat */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-cyan-400/10 bg-[#050b19]/65 px-4 py-2.5 backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <AssistantOrb
            status={status}
            avatarStyle={settings.avatarStyle}
            size="sm"
            onClick={toggleListening}
            assistantName={settings.assistantName}
          />
          <div className="hidden sm:block">
            <VoiceVisualizer status={status} compact />
          </div>
          <StatusIndicator status={status} compact />
          {isSpeakingAudio && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
              title="Stop speaking"
            >
              <VolumeX className="h-3 w-3" />
              <span className="hidden sm:inline">Stop Voice</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={clearCurrentConversation}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/12 hover:text-rose-200"
          title="Delete current conversation"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete Chat</span>
        </button>
      </div>

      {/* Scrollable Conversation Thread */}
      <div
        ref={containerRef}
        className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          {activeMessages.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              assistantName={settings.assistantName}
            />
          ))}

          <AnimatePresence>
            {activeToolCalls.length > 0 && <ToolExecutionStatus toolCalls={activeToolCalls} />}
            {isThinking && activeToolCalls.every((t) => t.status !== 'running') && (
              <ThinkingIndicator assistantName={settings.assistantName} />
            )}
          </AnimatePresence>

          <ChatErrorBanner error={chatError} onDismiss={() => setChatError('')} />

          {pendingMemorySuggestions && pendingMemorySuggestions.length > 0 && (
            <div className="glass-panel rounded-2xl border border-cyan-400/30 bg-cyan-500/8 p-4">
              <div className="mb-2.5 flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-cyan-300 uppercase">
                <Brain className="h-4 w-4" />
                <span>Review Suggested Memories</span>
              </div>
              <div className="space-y-2.5">
                {pendingMemorySuggestions.map((item) => (
                  <div
                    key={item.tempId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/75 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                          {item.category}
                        </span>
                        <span className="text-slate-100">{item.content}</span>
                      </div>
                      {item.errorMessage && (
                        <p className="mt-1 text-[11px] text-rose-300">{item.errorMessage}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.reviewState === 'saved' ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 font-mono text-[11px] text-emerald-200">
                          <Check className="h-3 w-3" /> Saved
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={item.reviewState === 'saving'}
                            onClick={() => approveMemorySuggestion(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/45 bg-cyan-500/20 px-2.5 py-1 font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                          >
                            {item.reviewState === 'saving' ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => dismissMemorySuggestion(item.tempId)}
                            className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-400 hover:bg-white/5 hover:text-slate-200"
                          >
                            Dismiss
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div ref={bottomRef} className="h-1 shrink-0" />
        </div>
      </div>
    </div>
  );
}
