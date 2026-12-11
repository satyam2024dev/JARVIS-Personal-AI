import {
  AlertTriangle,
  Loader2,
  MessageSquare,
  Quote,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatMessageTime } from '../../utils/dateFormatter';
import { normalizeMarkdownContent, sanitizeMarkdownUrl } from '../../utils/markdown';
import { DocumentStatusBadge, PageReferenceChips } from './DocumentStatusBadge';

const MAX_QUESTION_CHARS = 1500;

const SUGGESTED_QUESTIONS = [
  'Summarize the main conclusions and findings.',
  'What important deadlines or dates are mentioned?',
  'Explain the key metrics or tables in this document.',
];

export default function DocumentQaTab({
  document,
  qaHistory = [],
  isAsking = false,
  isLoadingHistory = false,
  onAskQuestion,
  onRequestClearHistory,
  onRefreshHistory,
}) {
  const [question, setQuestion] = useState('');

  if (!document) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isAsking) return;

    const historyPayload = qaHistory.slice(-3).flatMap((turn) => [
      { role: 'user', content: turn.question },
      { role: 'assistant', content: turn.answer },
    ]);

    const ok = await onAskQuestion(trimmed, historyPayload);
    if (ok) {
      setQuestion('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Clear History */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/20 bg-slate-950/65 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-cyan-400" />
          <span className="font-mono text-xs font-semibold text-white uppercase">
            Grounded Document Q&A ({qaHistory.length})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshHistory && (
            <button
              type="button"
              disabled={isAsking}
              onClick={onRefreshHistory}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-200 transition hover:border-cyan-400/40 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          )}
          {qaHistory.length > 0 && (
            <button
              type="button"
              disabled={isAsking}
              onClick={onRequestClearHistory}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-1.5 text-xs text-rose-100 transition hover:bg-rose-500/22 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Q&A History</span>
            </button>
          )}
        </div>
      </div>

      {/* Q&A History List */}
      <div className="jarvis-scroll max-h-[460px] space-y-3 overflow-y-auto pr-1">
        {isLoadingHistory ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-cyan-400" />
            Loading Q&A history...
          </div>
        ) : qaHistory.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-slate-950/60 px-4 py-10 text-center">
            <MessageSquare className="mx-auto h-7 w-7 text-slate-600" />
            <p className="mt-2 text-xs text-slate-400">
              Ask any question grounded in <span className="text-cyan-200">{document.fileName}</span>.
              Answers cite exact pages and supporting quotes, or clearly report missing evidence.
            </p>
          </div>
        ) : (
          qaHistory.map((item, idx) => (
            <div
              key={`${item.timestamp || idx}-${idx}`}
              className="space-y-2.5 rounded-2xl border border-white/10 bg-slate-950/70 p-4"
            >
              {/* User Question */}
              <div className="flex items-start justify-between gap-2">
                <div className="rounded-xl border border-blue-400/30 bg-blue-500/14 px-3.5 py-2 text-xs font-medium text-blue-50">
                  {item.question}
                </div>
                {item.timestamp && (
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">
                    {formatMessageTime(item.timestamp)}
                  </span>
                )}
              </div>

              {/* Assistant Answer */}
              <div
                className={`rounded-xl border p-3.5 space-y-2.5 ${
                  item.insufficientInformation
                    ? 'border-amber-400/40 bg-amber-500/10'
                    : 'border-cyan-400/20 bg-slate-900/75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <DocumentStatusBadge value={item.confidence || 'MEDIUM'} prefix="Confidence" />
                    {item.insufficientInformation && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-100 uppercase">
                        <AlertTriangle className="h-3 w-3" />
                        Insufficient Evidence in Document
                      </span>
                    )}
                  </div>
                  {!item.insufficientInformation && (
                    <PageReferenceChips pages={item.sourcePageReferences} label="Sources" />
                  )}
                </div>

                <div className="jarvis-markdown text-xs leading-relaxed text-slate-100 sm:text-sm">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    urlTransform={sanitizeMarkdownUrl}
                    components={{
                      a: ({ href, children }) => (
                        <a
                          href={sanitizeMarkdownUrl(href) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-cyan-300 underline decoration-cyan-400/50 hover:text-cyan-200"
                        >
                          {children}
                        </a>
                      ),
                    }}
                  >
                    {normalizeMarkdownContent(item.answer)}
                  </ReactMarkdown>
                </div>

                {/* Supporting Evidence Excerpts */}
                {!item.insufficientInformation &&
                  Array.isArray(item.supportingEvidence) &&
                  item.supportingEvidence.length > 0 && (
                    <div className="border-t border-white/10 pt-2.5 space-y-1.5">
                      <div className="flex items-center gap-1 font-mono text-[10px] text-cyan-300 uppercase">
                        <Quote className="h-3 w-3" />
                        <span>Supporting Evidence</span>
                      </div>
                      {item.supportingEvidence.map((ev, eIdx) => (
                        <div
                          key={eIdx}
                          className="rounded-lg border border-white/5 bg-slate-950/75 px-3 py-1.5 text-[11px] text-slate-300"
                        >
                          <span className="mr-2 font-mono text-[10px] font-semibold text-cyan-300">
                            [p.{ev.page}]
                          </span>
                          <span>&ldquo;{ev.excerpt}&rdquo;</span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Question Input Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-cyan-400/20 bg-slate-950/70 p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isAsking}
              onClick={() => setQuestion(q)}
              className="rounded-lg border border-white/10 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-cyan-400/35 hover:text-cyan-200 disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={question}
            maxLength={MAX_QUESTION_CHARS}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question grounded in this document..."
            aria-label="Ask document question"
            className="min-w-0 flex-1 rounded-xl border border-cyan-400/25 bg-slate-950 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={!question.trim() || isAsking}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isAsking ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Searching...</span>
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                <span>Ask</span>
              </>
            )}
          </button>
        </div>
        <div className="flex justify-end font-mono text-[10px] text-slate-500">
          {question.length}/{MAX_QUESTION_CHARS}
        </div>
      </form>
    </div>
  );
}
