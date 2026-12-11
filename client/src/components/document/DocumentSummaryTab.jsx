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
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <span className="font-mono text-xs font-semibold text-white uppercase">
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/80 px-3 py-2 text-xs text-slate-200 transition hover:border-cyan-400/40 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onGenerateSummary(selectedType)}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-45"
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
                    ? 'border-cyan-400/60 bg-cyan-500/18 text-white'
                    : 'border-white/10 bg-slate-900/70 text-slate-300 hover:border-cyan-400/35'
                } disabled:opacity-60`}
              >
                <div className="font-mono text-[11px] font-semibold text-cyan-200">
                  {mode.label}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">{mode.hint}</div>
              </button>
            );
          })}
        </div>

        {summary.errorMessage && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              status === 'PARTIAL'
                ? 'border-amber-400/40 bg-amber-500/12 text-amber-100'
                : 'border-rose-500/40 bg-rose-500/12 text-rose-100'
            }`}
          >
            {status === 'PARTIAL' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            )}
            <span>{summary.errorMessage}</span>
          </div>
        )}
      </div>

      {/* Summary Body */}
      {!hasContent ? (
        <div className="rounded-xl border border-white/10 bg-slate-950/60 px-4 py-10 text-center">
          <Sparkles className="mx-auto h-7 w-7 text-slate-600" />
          <p className="mt-2 text-xs text-slate-400">
            Select a summary mode above and click Generate Summary to analyze this document with Gemini.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Meta strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs">
            <PageReferenceChips pages={summary.sourcePageReferences} label="Referenced Pages" />
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-400">
              {summary.model && <span>Model: {summary.model}</span>}
              {summary.chunkCount > 0 && <span>Chunks: {summary.chunkCount}</span>}
              {summary.generatedAt && <span>Generated: {formatDateTime(summary.generatedAt)}</span>}
            </div>
          </div>

          {summary.shortSummary && (
            <div className="rounded-xl border border-cyan-400/20 bg-slate-950/65 p-4">
              <div className="font-mono text-[11px] text-cyan-300 uppercase">Overview</div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-100">{summary.shortSummary}</p>
            </div>
          )}

          {summary.detailedSummary && (
            <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4">
              <div className="font-mono text-[11px] text-cyan-300 uppercase">
                Detailed Synthesis
              </div>
              <div className="jarvis-markdown mt-2 text-sm leading-relaxed text-slate-200">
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
                  {normalizeMarkdownContent(summary.detailedSummary)}
                </ReactMarkdown>
              </div>
            </div>
          )}

          {Array.isArray(summary.sections) && summary.sections.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2.5">
              <div className="font-mono text-[11px] text-cyan-300 uppercase">
                Section-Wise Breakdown ({summary.sections.length})
              </div>
              <div className="space-y-2.5">
                {summary.sections.map((sec, idx) => (
                  <div
                    key={`${sec.section}-${idx}`}
                    className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-white">{sec.section}</h4>
                      <PageReferenceChips pages={sec.pages} label="Pg" />
                    </div>
                    <p className="text-xs leading-relaxed text-slate-300">{sec.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grid for Key Points, Dates, Action Items, Concepts, Definitions */}
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.isArray(summary.keyPoints) && summary.keyPoints.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300 uppercase">
                  <Lightbulb className="h-3.5 w-3.5" />
                  <span>Key Points ({summary.keyPoints.length})</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                  {summary.keyPoints.map((kp, idx) => (
                    <li key={idx}>{kp}</li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(summary.importantDates) && summary.importantDates.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300 uppercase">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Important Dates ({summary.importantDates.length})</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                  {summary.importantDates.map((dt, idx) => (
                    <li key={idx}>{dt}</li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(summary.actionItems) && summary.actionItems.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300 uppercase">
                  <CheckSquare className="h-3.5 w-3.5" />
                  <span>Action Items ({summary.actionItems.length})</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200">
                  {summary.actionItems.map((act, idx) => (
                    <li key={idx}>{act}</li>
                  ))}
                </ul>
              </div>
            )}

            {Array.isArray(summary.definitions) && summary.definitions.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300 uppercase">
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>Definitions ({summary.definitions.length})</span>
                </div>
                <dl className="space-y-2 text-xs">
                  {summary.definitions.map((d, idx) => (
                    <div key={idx} className="rounded-lg border border-white/5 bg-slate-900/60 p-2">
                      <dt className="font-semibold text-cyan-200">{d.term}</dt>
                      <dd className="mt-0.5 text-slate-300">{d.definition}</dd>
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
                <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300 uppercase">
                    <Cpu className="h-3.5 w-3.5" />
                    <span>Technical Concepts</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.technicalConcepts.map((c, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-100"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {summary.entities?.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300 uppercase">
                    <Tag className="h-3.5 w-3.5" />
                    <span>Key Entities</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.entities.map((ent, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg border border-blue-400/25 bg-blue-500/10 px-2 py-0.5 text-[11px] text-blue-100"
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
