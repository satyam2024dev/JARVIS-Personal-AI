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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#10A37F]" />
          <span className="font-mono text-xs font-semibold text-[#F5F5F5] uppercase">
            Grounded Document Q&A ({qaHistory.length})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefreshHistory && (
            <button
              type="button"
              disabled={isAsking}
              onClick={onRefreshHistory}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#F5F5F5] transition hover:bg-[#303030] disabled:opacity-50"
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-1.5 text-xs text-red-100 transition hover:bg-[#EF4444]/20 disabled:opacity-50"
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
          <div className="flex items-center justify-center py-8 text-xs text-[#A3A3A3]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#10A37F]" />
            Loading Q&A history...
          </div>
        ) : qaHistory.length === 0 ? (
          <div className="rounded-xl border border-[#303030] bg-[#171717] px-4 py-10 text-center">
            <MessageSquare className="mx-auto h-7 w-7 text-[#737373]" />
            <p className="mt-2 text-xs text-[#A3A3A3]">
              Ask any question grounded in <span className="text-[#10A37F]">{document.fileName}</span>.
              Answers cite exact pages and supporting quotes, or clearly report missing evidence.
            </p>
          </div>
        ) : (
          qaHistory.map((item, idx) => (
            <div
              key={`${item.timestamp || idx}-${idx}`}
              className="space-y-2.5 rounded-2xl border border-[#303030] bg-[#171717] p-4"
            >
              {/* User Question */}
              <div className="flex items-start justify-between gap-2">
                <div className="rounded-xl border border-[#303030] bg-[#262626] px-3.5 py-2 text-xs font-medium text-[#F5F5F5]">
                  {item.question}
                </div>
                {item.timestamp && (
                  <span className="shrink-0 font-mono text-[10px] text-[#737373]">
                    {formatMessageTime(item.timestamp)}
                  </span>
                )}
              </div>

              {/* Assistant Answer */}
              <div
                className={`space-y-2.5 rounded-xl border p-3.5 ${
                  item.insufficientInformation
                    ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10'
                    : 'border-[#303030] bg-[#1E1E1E]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <DocumentStatusBadge value={item.confidence || 'MEDIUM'} prefix="Confidence" />
                    {item.insufficientInformation && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#F59E0B]/45 bg-[#F59E0B]/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-100 uppercase">
                        <AlertTriangle className="h-3 w-3" />
                        Insufficient Evidence in Document
                      </span>
                    )}
                  </div>
                  {!item.insufficientInformation && (
                    <PageReferenceChips pages={item.sourcePageReferences} label="Sources" />
                  )}
                </div>

                <div className="jarvis-markdown text-xs leading-relaxed text-[#F5F5F5] sm:text-sm">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    urlTransform={sanitizeMarkdownUrl}
                    components={{
                      a: ({ href, children }) => (
                        <a
                          href={sanitizeMarkdownUrl(href) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#10A37F] underline decoration-[#10A37F]/50 hover:text-[#0E8F70]"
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
                    <div className="space-y-1.5 border-t border-[#303030] pt-2.5">
                      <div className="flex items-center gap-1 font-mono text-[10px] text-[#10A37F] uppercase">
                        <Quote className="h-3 w-3" />
                        <span>Supporting Evidence</span>
                      </div>
                      {item.supportingEvidence.map((ev, eIdx) => (
                        <div
                          key={eIdx}
                          className="rounded-lg border border-[#303030] bg-[#171717] px-3 py-1.5 text-[11px] text-[#A3A3A3]"
                        >
                          <span className="mr-2 font-mono text-[10px] font-semibold text-[#10A37F]">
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
        className="space-y-2.5 rounded-xl border border-[#303030] bg-[#171717] p-3.5"
      >
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isAsking}
              onClick={() => setQuestion(q)}
              className="rounded-lg border border-[#303030] bg-[#262626] px-2.5 py-1 text-[11px] text-[#A3A3A3] transition hover:border-[#10A37F]/50 hover:text-[#F5F5F5] disabled:opacity-50"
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
            className="min-w-0 flex-1 rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-2 text-xs text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={!question.trim() || isAsking}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#0E8F70] disabled:cursor-not-allowed disabled:opacity-45"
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
        <div className="flex justify-end font-mono text-[10px] text-[#737373]">
          {question.length}/{MAX_QUESTION_CHARS}
        </div>
      </form>
    </div>
  );
}
