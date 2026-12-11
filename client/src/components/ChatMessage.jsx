import {
  AlertTriangle,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileText,
  Image as ImageIcon,
  Monitor,
  RotateCw,
  Trash2,
  User,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { isValidElement, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAssistant } from '../hooks/useAssistant';
import { formatMessageTime } from '../utils/dateFormatter';
import { normalizeMarkdownContent, sanitizeMarkdownUrl } from '../utils/markdown';

function extractCodeText(children) {
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) return children.map(extractCodeText).join('');
  if (isValidElement(children)) {
    return extractCodeText(children.props?.children);
  }
  return '';
}

function CodeBlock({ children }) {
  const [copied, setCopied] = useState(false);

  const languageMatch = isValidElement(children)
    ? /language-([a-zA-Z0-9_-]+)/.exec(children.props?.className || '')
    : null;
  const language = languageMatch ? languageMatch[1] : 'code';

  const handleCopy = async () => {
    const raw = extractCodeText(children).replace(/\n$/, '');
    if (!raw || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-xl border border-[#303030] bg-[#111111]">
      <div className="flex items-center justify-between border-b border-[#303030] bg-[#1E1E1E] px-3.5 py-2">
        <span className="font-mono text-[11px] text-[#A3A3A3] uppercase">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#A3A3A3] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
          aria-label="Copy code block"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-[#10A37F]" />
              <span className="text-[#10A37F]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="jarvis-scroll overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-[#F5F5F5] [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
        {children}
      </pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS = {
  h1: ({ children }) => (
    <h1 className="mt-5 mb-2.5 border-b border-[#303030] pb-1.5 text-xl font-semibold text-[#F5F5F5] first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-4 mb-2 text-lg font-semibold text-[#F5F5F5] first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3.5 mb-1.5 text-base font-semibold text-[#F5F5F5] first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-3 mb-1 text-sm font-semibold text-[#F5F5F5] first:mt-0">{children}</h4>
  ),
  p: ({ children }) => (
    <p className="my-2.5 leading-7 text-[#F5F5F5]/95 first:mt-0 last:mb-0">{children}</p>
  ),
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  em: ({ children }) => <em className="italic text-[#F5F5F5]/90">{children}</em>,
  ul: ({ children }) => (
    <ul className="my-2.5 list-disc space-y-1.5 pl-5 marker:text-[#737373]">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2.5 list-decimal space-y-1.5 pl-5 marker:text-xs marker:text-[#737373]">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-7 [&>p]:my-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-[#10A37F] pl-3.5 text-[#A3A3A3] italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-[#303030]" />,
  a: ({ href, children }) => {
    if (!href) return <span className="text-[#A3A3A3]">{children}</span>;
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[#10A37F] underline decoration-[#10A37F]/50 underline-offset-2 transition hover:text-[#0E8F70]"
      >
        {children}
      </a>
    );
  },
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ children, className }) => (
    <code
      className={`rounded-md border border-[#303030] bg-[#262626] px-1.5 py-0.5 font-mono text-[12.5px] text-[#F5F5F5] ${
        className || ''
      }`}
    >
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="jarvis-scroll my-3 overflow-x-auto rounded-xl border border-[#303030]">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-[#1E1E1E] font-mono text-[11px] text-[#A3A3A3] uppercase">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="border-b border-[#303030] px-3 py-2 font-semibold">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-b border-[#262626] px-3 py-2 text-[#F5F5F5]">{children}</td>
  ),
};

export default function ChatMessage({
  message,
  assistantName = 'J.A.R.V.I.S.',
  canRegenerate = false,
  onRegenerate,
}) {
  const {
    resolvedActions,
    confirmDeleteTaskAction,
    cancelDeleteTaskAction,
    speechSynthesisSupported,
    isSpeakingAudio,
    speakText,
    stopSpeaking,
  } = useAssistant();

  const [copiedReply, setCopiedReply] = useState(false);

  const isUser = message.role === 'user';
  const formattedTime = formatMessageTime(message.timestamp);
  const attachments = useMemo(
    () => (Array.isArray(message.attachments) ? message.attachments : []),
    [message.attachments]
  );
  const toolExecutions = message.metadata?.toolExecutions || [];
  const pendingActions = message.metadata?.pendingActions || [];

  const normalizedMarkdown = useMemo(
    () => (isUser ? '' : normalizeMarkdownContent(message.content)),
    [isUser, message.content]
  );

  const handleCopyReply = async () => {
    if (!message.content || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedReply(true);
      setTimeout(() => setCopiedReply(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (isUser) {
    return (
      <div className="flex w-full justify-end gap-3">
        <div className="flex min-w-0 max-w-[85%] flex-col items-end sm:max-w-[75%]">
          <div className="max-w-full rounded-2xl rounded-br-sm border border-[#303030] bg-[#262626] px-4 py-2.5 text-[15px] leading-relaxed text-[#F5F5F5] break-words [overflow-wrap:anywhere]">
            <div className="space-y-2">
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {attachments.map((att, idx) => {
                    const freshStatus = att?.freshness?.status;
                    const freshTone =
                      freshStatus === 'STALE' || freshStatus === 'NO_RECENT_FRAME' || freshStatus === 'EXPIRED'
                        ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                        : 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3]';
                    const IconComp =
                      att.kind === 'DOCUMENT'
                        ? FileText
                        : att.kind === 'CAMERA_CONTEXT' || att.kind === 'CAMERA_SNAPSHOT'
                          ? Camera
                          : att.kind === 'SCREEN'
                            ? Monitor
                            : att.kind === 'VISION_HISTORY'
                              ? Eye
                              : ImageIcon;
                    return (
                      <span
                        key={`${att.kind}-${att.label}-${idx}`}
                        className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10px] ${freshTone}`}
                      >
                        <IconComp className="h-3 w-3 shrink-0" />
                        <span className="max-w-[180px] truncate">{att.label || att.kind}</span>
                        {Array.isArray(att.retrievedPages) && att.retrievedPages.length > 0 && (
                          <span className="opacity-80">p.{att.retrievedPages.join(',')}</span>
                        )}
                        {freshStatus && freshStatus !== 'NONE' && (
                          <span className="rounded bg-[#171717] px-1 py-0.5 text-[9px] uppercase">
                            {freshStatus.replace(/_/g, ' ')}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
              <span className="whitespace-pre-wrap">{message.content}</span>
            </div>
          </div>
          {formattedTime && (
            <span className="mt-1 px-1 text-[11px] text-[#737373]">{formattedTime}</span>
          )}
        </div>
        <div className="mt-0.5 hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#303030] bg-[#262626] text-[#A3A3A3] sm:flex">
          <User className="h-3.5 w-3.5" />
        </div>
      </div>
    );
  }

  return (
    <div className="group flex w-full items-start gap-3.5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#303030] bg-[#1E1E1E] text-[#10A37F]">
        <Bot className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#F5F5F5]">{assistantName}</span>
          {message.isStreaming && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#303030] bg-[#1E1E1E] px-2 py-0.5 text-[10px] text-[#10A37F]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10A37F]" />
              Streaming
            </span>
          )}
          {formattedTime && <span className="text-[11px] text-[#737373]">{formattedTime}</span>}
        </div>

        {/* Clean Assistant Typography Directly on Reading Canvas */}
        <div className="min-w-0 text-[15px] leading-relaxed text-[#F5F5F5] break-words [overflow-wrap:anywhere]">
          {toolExecutions.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {toolExecutions.map((tool) => (
                <span
                  key={tool.callId || `${tool.name}-${tool.summary}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                    tool.success
                      ? 'border-[#303030] bg-[#1E1E1E] text-[#A3A3A3]'
                      : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                  }`}
                >
                  {tool.success ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-[#10A37F]" />
                  ) : (
                    <XCircle className="h-3 w-3 shrink-0 text-[#EF4444]" />
                  )}
                  <span className="max-w-[280px] truncate">{tool.summary}</span>
                </span>
              ))}
            </div>
          )}

          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            urlTransform={sanitizeMarkdownUrl}
            components={MARKDOWN_COMPONENTS}
          >
            {normalizedMarkdown}
          </ReactMarkdown>

          {pendingActions.map((action, idx) => {
            if (action?.type !== 'confirm_delete_task') return null;
            const actionKey = `${message.id}-${action.taskId}-${idx}`;
            const resolution = resolvedActions[actionKey];

            return (
              <div
                key={actionKey}
                className="mt-3 rounded-xl border border-[#F59E0B]/40 bg-[#1E1E1E] p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#F59E0B]">
                      Confirm Task Deletion
                    </div>
                    <div className="mt-1 text-xs text-[#A3A3A3]">
                      Task: <strong className="text-[#F5F5F5]">{action.title}</strong> ({action.priority} · {action.status})
                    </div>

                    {resolution?.state === 'confirmed' ? (
                      <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#10A37F]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Task deleted permanently.
                      </div>
                    ) : resolution?.state === 'cancelled' ? (
                      <div className="mt-2 text-xs text-[#737373]">
                        Deletion cancelled. Task was kept.
                      </div>
                    ) : (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={resolution?.state === 'processing'}
                          onClick={() => confirmDeleteTaskAction(actionKey, action.taskId)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#DC2626] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {resolution?.state === 'processing' ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => cancelDeleteTaskAction(actionKey)}
                          className="rounded-lg border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#A3A3A3] hover:text-[#F5F5F5]"
                        >
                          Cancel
                        </button>
                        {resolution?.state === 'error' && (
                          <span className="text-xs text-[#EF4444]">{resolution.message}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {message.isStreaming && (
            <span
              className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-[#10A37F] align-middle"
              aria-hidden="true"
            />
          )}
        </div>

        {/* Assistant Message Action Bar */}
        {!message.isStreaming && message.content && (
          <div className="mt-2 flex items-center gap-1 text-[#737373] opacity-90 transition md:opacity-0 md:group-hover:opacity-100">
            <button
              type="button"
              onClick={handleCopyReply}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
              aria-label="Copy response"
              title="Copy response"
            >
              {copiedReply ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#10A37F]" />
                  <span className="text-[#10A37F]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>

            {speechSynthesisSupported && (
              <button
                type="button"
                onClick={() =>
                  isSpeakingAudio
                    ? stopSpeaking()
                    : speakText(message.content, null, { force: true })
                }
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
                title={isSpeakingAudio ? 'Stop speaking' : 'Read message aloud'}
                aria-label={isSpeakingAudio ? 'Stop speaking' : 'Read message aloud'}
              >
                {isSpeakingAudio ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-[#F59E0B]" />
                    <span className="text-[#F59E0B]">Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Read aloud</span>
                  </>
                )}
              </button>
            )}

            {canRegenerate && typeof onRegenerate === 'function' && (
              <button
                type="button"
                onClick={onRegenerate}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition hover:bg-[#262626] hover:text-[#F5F5F5]"
                aria-label="Regenerate response"
                title="Regenerate response"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>Regenerate</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
