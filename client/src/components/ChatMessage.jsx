import { motion } from 'framer-motion';
import { AlertTriangle, Bot, Camera, Check, CheckCircle2, Copy, Eye, FileText, Image as ImageIcon, Monitor, Trash2, User, Volume2, VolumeX, XCircle } from 'lucide-react';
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
      // Ignore clipboard failures in restricted browser contexts
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-cyan-400/20 bg-[#020612]/90 shadow-inner">
      <div className="flex items-center justify-between border-b border-cyan-400/12 bg-slate-900/75 px-3.5 py-1.5">
        <span className="font-mono text-[10px] tracking-wider text-cyan-300/85 uppercase">
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
          aria-label="Copy code block"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-300" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="jarvis-scroll overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-cyan-100 [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
        {children}
      </pre>
    </div>
  );
}

const MARKDOWN_COMPONENTS = {
  h1: ({ children }) => (
    <h1 className="mt-4 mb-2 border-b border-cyan-400/15 pb-1 font-display text-xl font-bold tracking-wide text-white first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-4 mb-2 font-display text-lg font-bold tracking-wide text-cyan-100 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3.5 mb-1.5 font-display text-base font-semibold tracking-wide text-cyan-200 first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-3 mb-1 font-display text-sm font-semibold tracking-wider text-slate-100 uppercase first:mt-0">
      {children}
    </h4>
  ),
  p: ({ children }) => <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  em: ({ children }) => <em className="italic text-cyan-100/90">{children}</em>,
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1.5 pl-5 marker:text-cyan-400">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1.5 pl-5 marker:font-mono marker:text-xs marker:text-cyan-400">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-relaxed [&>p]:my-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2.5 rounded-r-xl border-l-2 border-cyan-400/65 bg-cyan-500/6 py-1.5 pr-3 pl-3.5 text-slate-300 italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-cyan-400/15" />,
  a: ({ href, children }) => {
    if (!href) return <span className="text-slate-300">{children}</span>;
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-cyan-300 underline decoration-cyan-400/45 underline-offset-2 transition hover:text-cyan-200"
      >
        {children}
      </a>
    );
  },
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ children, className }) => (
    <code
      className={`rounded-md border border-cyan-400/20 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[12px] text-cyan-200 ${
        className || ''
      }`}
    >
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="jarvis-scroll my-3 overflow-x-auto rounded-xl border border-cyan-400/20">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-cyan-500/10 font-mono text-[11px] text-cyan-200 uppercase">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="border-b border-cyan-400/20 px-3 py-2 font-semibold">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-b border-white/8 px-3 py-2 text-slate-200">{children}</td>
  ),
};

export default function ChatMessage({ message, assistantName = 'J.A.R.V.I.S.' }) {
  const {
    resolvedActions,
    confirmDeleteTaskAction,
    cancelDeleteTaskAction,
    speechSynthesisSupported,
    isSpeakingAudio,
    speakText,
    stopSpeaking,
  } = useAssistant();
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className={`flex w-full gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      {!isUser && (
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/12 text-cyan-300 shadow-[0_0_14px_rgba(0,229,255,0.18)]">
          <Bot className="h-4 w-4" />
        </div>
      )}

      <div
        className={`flex min-w-0 max-w-[88%] flex-col sm:max-w-[78%] ${
          isUser ? 'items-end' : 'items-start'
        }`}
      >
        {/* Sender + Timestamp */}
        <div className="mb-1 flex max-w-full flex-wrap items-center gap-2 px-1">
          <span className="truncate font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
            {isUser ? 'You' : assistantName}
          </span>
          {!isUser && message.isStreaming && (
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[9px] tracking-wider text-cyan-200 uppercase">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
              Streaming
            </span>
          )}
          {formattedTime && (
            <span className="font-mono text-[10px] text-slate-500">{formattedTime}</span>
          )}
          {!isUser && !message.isStreaming && speechSynthesisSupported && message.content && (
            <button
              type="button"
              onClick={() =>
                isSpeakingAudio
                  ? stopSpeaking()
                  : speakText(message.content, null, { force: true })
              }
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
              title={isSpeakingAudio ? 'Stop speaking' : 'Read message aloud'}
              aria-label={isSpeakingAudio ? 'Stop speaking' : 'Read message aloud'}
            >
              {isSpeakingAudio ? (
                <VolumeX className="h-3 w-3 text-amber-300" />
              ) : (
                <Volume2 className="h-3 w-3" />
              )}
            </button>
          )}
        </div>

        {/* Bubble */}
        <div
          className={`max-w-full rounded-2xl px-4 py-3 text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
            isUser
              ? 'rounded-tr-sm border border-cyan-400/35 bg-gradient-to-br from-cyan-500/20 to-blue-600/25 text-slate-100 whitespace-pre-wrap shadow-[0_6px_24px_-8px_rgba(0,229,255,0.28)]'
              : 'glass-panel-subtle rounded-tl-sm border-cyan-400/20 text-slate-200'
          }`}
        >
          {isUser ? (
            <div className="space-y-2">
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {attachments.map((att, idx) => {
                    const freshStatus = att?.freshness?.status;
                    const freshTone =
                      freshStatus === 'STALE' || freshStatus === 'NO_RECENT_FRAME'
                        ? 'border-amber-400/35 bg-amber-500/15 text-amber-100'
                        : 'border-cyan-300/35 bg-cyan-500/15 text-cyan-100';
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
                          <span className="rounded bg-black/25 px-1 py-0.5 text-[9px] uppercase">
                            {freshStatus.replace(/_/g, ' ')}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
              <span>{message.content}</span>
            </div>
          ) : (
            <div className="min-w-0 space-y-1">
              {toolExecutions.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {toolExecutions.map((tool) => (
                    <span
                      key={tool.callId || `${tool.name}-${tool.summary}`}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10px] ${
                        tool.success
                          ? 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200'
                          : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      {tool.success ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-cyan-300" />
                      ) : (
                        <XCircle className="h-3 w-3 shrink-0 text-rose-300" />
                      )}
                      <span className="truncate max-w-[260px]">{tool.summary}</span>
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
                    className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[11px] font-semibold tracking-wider text-amber-200 uppercase">
                          Confirm Task Deletion
                        </div>
                        <div className="mt-1 text-xs text-slate-200">
                          Task: <strong className="text-white">{action.title}</strong> ({action.priority} · {action.status})
                        </div>

                        {resolution?.state === 'confirmed' ? (
                          <div className="mt-2 inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Task deleted permanently.
                          </div>
                        ) : resolution?.state === 'cancelled' ? (
                          <div className="mt-2 font-mono text-[11px] text-slate-400">
                            Deletion cancelled. Task was kept.
                          </div>
                        ) : (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={resolution?.state === 'processing'}
                              onClick={() => confirmDeleteTaskAction(actionKey, action.taskId)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/25 px-3 py-1 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/40 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {resolution?.state === 'processing' ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => cancelDeleteTaskAction(actionKey)}
                              className="rounded-lg border border-white/15 px-3 py-1 text-xs text-slate-300 hover:bg-white/10"
                            >
                              Cancel
                            </button>
                            {resolution?.state === 'error' && (
                              <span className="font-mono text-[11px] text-rose-300">
                                {resolution.message}
                              </span>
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
                  className="inline-block h-4 w-1.5 animate-pulse bg-cyan-400 align-middle"
                  aria-hidden="true"
                />
              )}
            </div>
          )}
        </div>
      </div>

      {isUser && (
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-blue-400/35 bg-blue-600/20 text-blue-200">
          <User className="h-4 w-4" />
        </div>
      )}
    </motion.div>
  );
}
