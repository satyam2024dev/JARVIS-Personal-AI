import {
  AlertCircle,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Trash2,
  VolumeX,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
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
    <div className="flex items-start gap-3.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#1E1E1E] text-[#10A37F]">
        <Wrench className="h-3.5 w-3.5" />
      </div>
      <div className="flex max-w-xl flex-col gap-2 rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-2.5">
        {toolCalls.map((tool) => (
          <div key={tool.callId} className="flex items-center gap-2.5 text-xs">
            {tool.status === 'running' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#10A37F]" />
            ) : tool.status === 'completed' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#10A37F]" />
            ) : (
              <XCircle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
            )}
            <div className="min-w-0">
              <span className="font-mono text-[#F5F5F5]">
                {tool.status === 'running' ? tool.statusText : tool.summary || tool.statusText}
              </span>
              {tool.status === 'error' && tool.error && (
                <div className="font-mono text-[11px] text-[#EF4444]">{tool.error}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ThinkingIndicator({ assistantName }) {
  return (
    <div className="flex items-center gap-3.5">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#1E1E1E] text-[#10A37F]">
        <Bot className="h-4 w-4" />
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-2 text-xs text-[#A3A3A3]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#10A37F]" />
        <span>{assistantName} is thinking...</span>
      </div>
    </div>
  );
}

function ChatErrorBanner({ error, onDismiss }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="mx-auto mt-3 flex w-full max-w-[850px] items-start justify-between gap-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#EF4444]"
    >
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{error}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="rounded p-0.5 transition hover:bg-[#EF4444]/20"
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
        <Loader2 className="h-6 w-6 animate-spin text-[#10A37F]" />
        <p className="text-xs font-medium text-[#A3A3A3]">Loading conversation...</p>
      </div>
    );
  }

  const hasMessages = activeMessages.length > 0;

  // Locate latest completed assistant message index and preceding user prompt for Regenerate
  let lastAssistantIndex = -1;
  for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
    if (activeMessages[i]?.role === 'assistant' && !activeMessages[i]?.isStreaming) {
      lastAssistantIndex = i;
      break;
    }
  }
  const handleRegenerateLast = () => {
    if (isThinking || lastAssistantIndex <= 0) return;
    for (let j = lastAssistantIndex - 1; j >= 0; j -= 1) {
      if (activeMessages[j]?.role === 'user' && activeMessages[j]?.content) {
        sendMessage(activeMessages[j].content);
        break;
      }
    }
  };

  if (!hasMessages) {
    return (
      <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex min-h-full w-full max-w-[850px] flex-col items-center justify-center text-center">
          <div className="mb-5">
            <AssistantOrb
              status={status}
              avatarStyle={settings.avatarStyle}
              size="lg"
              onClick={toggleListening}
              assistantName={settings.assistantName}
            />
          </div>

          <h1 className="max-w-full break-words text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl">
            How can I help, {user?.name || settings.operatorName}?
          </h1>
          <p className="mt-2 max-w-md text-sm text-[#A3A3A3]">
            Ask a question, upload an image or document, or click the {settings.assistantName} core to speak.
          </p>

          <div className="mt-4 flex flex-col items-center gap-2.5">
            <StatusIndicator status={status} />
            {(status === ASSISTANT_STATES.LISTENING ||
              status === ASSISTANT_STATES.SPEAKING ||
              status === ASSISTANT_STATES.THINKING) && <VoiceVisualizer status={status} />}
          </div>

          <ChatErrorBanner error={chatError} onDismiss={() => setChatError('')} />

          {/* Clean 2x2 Quick Prompts Grid */}
          <div className="mt-7 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendMessage(prompt)}
                className="flex items-center gap-2.5 rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-3 text-left text-xs font-medium text-[#F5F5F5] transition hover:border-[#404040] hover:bg-[#262626]"
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#10A37F]" />
                <span className="truncate">{prompt}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Compact Session Controls Strip on Mobile / Voice Active */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#262626] bg-[#171717] px-4 py-2 sm:px-6 sm:hidden">
        <div className="flex items-center gap-2.5">
          <AssistantOrb
            status={status}
            avatarStyle={settings.avatarStyle}
            size="sm"
            onClick={toggleListening}
            assistantName={settings.assistantName}
          />
          <VoiceVisualizer status={status} compact />
        </div>
        <div className="flex items-center gap-2">
          {isSpeakingAudio && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="inline-flex items-center gap-1 rounded-lg border border-[#F59E0B]/40 bg-[#262626] px-2 py-1 text-[11px] text-[#F59E0B]"
            >
              <VolumeX className="h-3 w-3" />
              Stop Voice
            </button>
          )}
          <button
            type="button"
            onClick={clearCurrentConversation}
            className="inline-flex items-center gap-1 rounded-lg border border-[#303030] bg-[#1E1E1E] px-2.5 py-1 text-[11px] text-[#A3A3A3] hover:text-[#EF4444]"
            title="Delete current conversation"
          >
            <Trash2 className="h-3 w-3" />
            <span>Delete Chat</span>
          </button>
        </div>
      </div>

      {/* Scrollable Centered Conversation Thread (Max 850px) */}
      <div
        ref={containerRef}
        className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-[850px] flex-col gap-6">
          {activeMessages.map((msg, idx) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              assistantName={settings.assistantName}
              canRegenerate={!isThinking && idx === lastAssistantIndex}
              onRegenerate={handleRegenerateLast}
            />
          ))}

          {activeToolCalls.length > 0 && <ToolExecutionStatus toolCalls={activeToolCalls} />}
          {isThinking && activeToolCalls.every((t) => t.status !== 'running') && (
            <ThinkingIndicator assistantName={settings.assistantName} />
          )}

          <ChatErrorBanner error={chatError} onDismiss={() => setChatError('')} />

          {pendingMemorySuggestions && pendingMemorySuggestions.length > 0 && (
            <div className="rounded-xl border border-[#303030] bg-[#1E1E1E] p-4">
              <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-[#F5F5F5]">
                <Brain className="h-4 w-4 text-[#10A37F]" />
                <span>Review Suggested Memories</span>
              </div>
              <div className="space-y-2">
                {pendingMemorySuggestions.map((item) => (
                  <div
                    key={item.tempId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#303030] bg-[#171717] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#262626] px-1.5 py-0.5 font-mono text-[10px] text-[#A3A3A3]">
                          {item.category}
                        </span>
                        <span className="text-[#F5F5F5]">{item.content}</span>
                      </div>
                      {item.errorMessage && (
                        <p className="mt-1 text-[11px] text-[#EF4444]">{item.errorMessage}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.reviewState === 'saved' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#10A37F]">
                          <Check className="h-3.5 w-3.5" /> Saved
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={item.reviewState === 'saving'}
                            onClick={() => approveMemorySuggestion(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#10A37F] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0E8F70] disabled:opacity-50"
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
                            className="rounded-lg border border-[#303030] px-2.5 py-1 text-xs text-[#A3A3A3] hover:bg-[#262626] hover:text-[#F5F5F5]"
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
