import {
  AlertCircle,
  AlertTriangle,
  BookMarked,
  Calendar,
  CheckSquare,
  Cpu,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sparkles,
  Tag,
} from 'lucide-react';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { DOCUMENT_SUMMARY_TYPES } from '../../services/documentService';
import { formatDateTime } from '../../utils/dateFormatter';
import { normalizeMarkdownContent, sanitizeMarkdownUrl } from '../../utils/markdown';
import { DocumentStatusBadge, PageReferenceChips } from './DocumentStatusBadge';

export default function DocumentSummaryTab({
  document,
  isSummarizing = false,
  onGenerateSummary,
  onRefreshSummary,
}) {
  const [selectedType, setSelectedType] = useState(
    document?.summary?.summaryType || 'DETAILED'
  );

  if (!document) return null;

  const summary = document.summary || { status: 'IDLE' };
  const status = summary.status || 'IDLE';
  const hasContent = Boolean(
    summary.shortSummary ||
      summary.detailedSummary ||
      (summary.sections && summary.sections.length > 0) ||
      (summary.keyPoints && summary.keyPoints.length > 0)
  );
  const busy = isSummarizing || status === 'PROCESSING';

  return (
    <div className="space-y-4">
      {/* Mode Selector + Trigger */}
      <div className="rounded-xl border border-cyan-400/20 bg-slate-950/65 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#10A37F]" />
            <span className="font-mono text-xs font-semibold text-[#F5F5F5] uppercase">
              AI Hierarchical Summary
            </span>
            <DocumentStatusBadge value={status} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefreshSummary && (
              <button
                type="button"
                disabled={busy}
                onClick={onRefreshSummary}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#262626] px-3 py-2 text-xs text-[#F5F5F5] transition hover:bg-[#303030] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onGenerateSummary(selectedType)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#0E8F70] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Summarizing ({selectedType})...</span>
                </>
              ) : (
                <>
                  {hasContent ? <RefreshCw className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                  <span>{hasContent ? 'Regenerate Summary' : 'Generate Summary'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {DOCUMENT_SUMMARY_TYPES.map((mode) => {
            const active = selectedType === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                disabled={busy}
                onClick={() => setSelectedType(mode.value)}
                className={`rounded-xl border p-2.5 text-left transition ${
                  active
                    ? 'border-[#10A37F]/70 bg-[#10A37F]/12 text-[#F5F5F5]'
                    : 'border-[#303030] bg-[#171717] text-[#A3A3A3] hover:border-[#404040]'
                } disabled:opacity-60`}
              >
                <div className="font-mono text-[11px] font-semibold text-[#10A37F]">
                  {mode.label}
                </div>
                <div className="mt-0.5 text-[11px] text-[#A3A3A3]">{mode.hint}</div>
              </button>
            );
          })}
        </div>

        {summary.errorMessage && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              status === 'PARTIAL'
                ? 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-amber-100'
                : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-red-100'
            }`}
          >
            {status === 'PARTIAL' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            )}
            <span>{summary.errorMessage}</span>
          </div>
        )}
      </div>

      {/* Summary Body */}
      {!hasContent ? (
        <div className="rounded-xl border border-[#303030] bg-[#171717] px-4 py-10 text-center">
          <Sparkles className="mx-auto h-7 w-7 text-[#737373]" />
          <p className="mt-2 text-xs text-[#A3A3A3]">
            Select a summary mode above and click Generate Summary to analyze this document with Gemini.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Meta strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#303030] bg-[#171717] px-4 py-2.5 text-xs">
            <PageReferenceChips pages={summary.sourcePageReferences} label="Referenced Pages" />
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[#737373]">
              {summary.model && <span>Model: {summary.model}</span>}
              {summary.chunkCount > 0 && <span>Chunks: {summary.chunkCount}</span>}
              {summary.generatedAt && <span>Generated: {formatDateTime(summary.generatedAt)}</span>}
            </div>
          </div>

          {summary.shortSummary && (
            <div className="rounded-xl border border-[#10A37F]/30 bg-[#10A37F]/10 p-4">
              <div className="font-mono text-[11px] text-[#10A37F] uppercase">Overview</div>
              <p className="mt-1.5 text-sm leading-relaxed text-[#F5F5F5]">{summary.shortSummary}</p>
            </div>
          )}

          {summary.detailedSummary && (
            <div className="rounded-xl border border-[#303030] bg-[#171717] p-4">
              <div className="font-mono text-[11px] text-[#10A37F] uppercase">
                Detailed Synthesis
              </div>
              <div className="jarvis-markdown mt-2 text-sm leading-relaxed text-[#F5F5F5]">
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
                  {normalizeMarkdownContent(summary.detailedSummary)}
                </ReactMarkdown>
              </div>
            </div>
          )}

          {Array.isArray(summary.sections) && summary.sections.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-[#303030] bg-[#171717] p-4">
              <div className="font-mono text-[11px] text-[#10A37F] uppercase">
                Section-Wise Breakdown ({summary.sections.length})
              </div>
              <div className="space-y-2.5">
                {summary.sections.map((sec, idx) => (
                  <div
                    key={`${sec.section}-${idx}`}
                    className="space-y-1.5 rounded-xl border border-[#303030] bg-[#1E1E1E] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-[#F5F5F5]">{sec.section}</h4>
                      <PageReferenceChips pages={sec.pages} label="Pg" />
                    </div>
                    <p className="text-xs leading-relaxed text-[#A3A3A3]">{sec.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grid for Key Points, Dates, Action Items, Concepts, Definitions */}
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.isArray(summary.keyPoints) && summary.keyPoints.length > 0 && (
              <div className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-4">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#10A37F] uppercase">
                  <Lightbulb className="h-3.5 w-3.5" />
                  <span>Key Points ({summary.keyPoints.length})</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-[#F5F5F5]">
                  {summary.keyPoints.map((kp, idx) => (
                    <li key={idx}>{kp}</li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(summary.importantDates) && summary.importantDates.length > 0 && (
              <div className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-4">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#10A37F] uppercase">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Important Dates ({summary.importantDates.length})</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-[#F5F5F5]">
                  {summary.importantDates.map((dt, idx) => (
                    <li key={idx}>{dt}</li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(summary.actionItems) && summary.actionItems.length > 0 && (
              <div className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-4">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#10A37F] uppercase">
                  <CheckSquare className="h-3.5 w-3.5" />
                  <span>Action Items ({summary.actionItems.length})</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-[#F5F5F5]">
                  {summary.actionItems.map((act, idx) => (
                    <li key={idx}>{act}</li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(summary.definitions) && summary.definitions.length > 0 && (
              <div className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-4">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#10A37F] uppercase">
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>Definitions ({summary.definitions.length})</span>
                </div>
                <dl className="space-y-2 text-xs">
                  {summary.definitions.map((d, idx) => (
                    <div key={idx} className="rounded-lg border border-[#303030] bg-[#1E1E1E] p-2">
                      <dt className="font-semibold text-[#10A37F]">{d.term}</dt>
                      <dd className="mt-0.5 text-[#A3A3A3]">{d.definition}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>

          {((summary.technicalConcepts && summary.technicalConcepts.length > 0) ||
            (summary.entities && summary.entities.length > 0)) && (
            <div className="grid gap-4 lg:grid-cols-2">
              {summary.technicalConcepts?.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-4">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#10A37F] uppercase">
                    <Cpu className="h-3.5 w-3.5" />
                    <span>Technical Concepts</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.technicalConcepts.map((c, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg border border-[#10A37F]/35 bg-[#10A37F]/12 px-2 py-0.5 text-[11px] text-[#F5F5F5]"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {summary.entities?.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-4">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#10A37F] uppercase">
                    <Tag className="h-3.5 w-3.5" />
                    <span>Key Entities</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.entities.map((ent, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg border border-[#303030] bg-[#262626] px-2 py-0.5 text-[11px] text-[#F5F5F5]"
                      >
                        {ent}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
