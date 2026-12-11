import {
  AlertCircle,
  AlertTriangle,
  BarChart2,
  BookMarked,
  Calendar,
  CheckSquare,
  Database,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Table as TableIcon,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { DOCUMENT_EXTRACTION_CATEGORIES } from '../../services/documentService';
import { formatDateTime } from '../../utils/dateFormatter';
import { DocumentStatusBadge, PageReferenceChips } from './DocumentStatusBadge';

const ENTITY_GROUP_LABELS = [
  { key: 'people', label: 'People' },
  { key: 'organizations', label: 'Organizations' },
  { key: 'companies', label: 'Companies' },
  { key: 'locations', label: 'Locations' },
  { key: 'products', label: 'Products' },
  { key: 'technologies', label: 'Technologies' },
  { key: 'departments', label: 'Departments' },
];

export default function DocumentExtractionTab({
  document,
  isExtracting = false,
  onRunExtraction,
  onRequestResetExtraction,
  onRefreshExtraction,
}) {
  const [selectedCategories, setSelectedCategories] = useState(
    DOCUMENT_EXTRACTION_CATEGORIES.map((c) => c.value)
  );

  if (!document) return null;

  const extraction = document.structuredExtraction || { status: 'IDLE' };
  const status = extraction.status || 'IDLE';
  const busy = isExtracting || status === 'PROCESSING';

  const entities = extraction.entities || {};
  const dates = Array.isArray(extraction.dates) ? extraction.dates : [];
  const metrics = Array.isArray(extraction.metrics) ? extraction.metrics : [];
  const definitions = Array.isArray(extraction.definitions) ? extraction.definitions : [];
  const actionItems = Array.isArray(extraction.actionItems) ? extraction.actionItems : [];
  const tables = Array.isArray(extraction.tables) ? extraction.tables : [];
  const keyValues = Array.isArray(extraction.keyValues) ? extraction.keyValues : [];

  const totalEntities = ENTITY_GROUP_LABELS.reduce(
    (sum, g) => sum + (Array.isArray(entities[g.key]) ? entities[g.key].length : 0),
    0
  );

  const hasAnyResults =
    status === 'COMPLETED' ||
    status === 'PARTIAL' ||
    totalEntities > 0 ||
    dates.length > 0 ||
    metrics.length > 0 ||
    definitions.length > 0 ||
    actionItems.length > 0 ||
    tables.length > 0 ||
    keyValues.length > 0;

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const selectAllCategories = () => {
    setSelectedCategories(DOCUMENT_EXTRACTION_CATEGORIES.map((c) => c.value));
  };

  return (
    <div className="space-y-4">
      {/* Control Panel */}
      <div className="rounded-xl border border-cyan-400/20 bg-slate-950/65 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-cyan-400" />
            <span className="font-mono text-xs font-semibold text-white uppercase">
              Structured Data Extraction
            </span>
            <DocumentStatusBadge value={status} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefreshExtraction && (
              <button
                type="button"
                disabled={busy}
                onClick={onRefreshExtraction}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-200 transition hover:border-cyan-400/40 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh</span>
              </button>
            )}
            {hasAnyResults && (
              <button
                type="button"
                disabled={busy}
                onClick={onRequestResetExtraction}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-1.5 text-xs text-rose-100 transition hover:bg-rose-500/22 disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Extraction</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy || selectedCategories.length === 0}
              onClick={() => onRunExtraction(selectedCategories)}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-1.5 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Extracting ({selectedCategories.length})...</span>
                </>
              ) : (
                <>
                  {hasAnyResults ? (
                    <RefreshCw className="h-3.5 w-3.5" />
                  ) : (
                    <Database className="h-3.5 w-3.5" />
                  )}
                  <span>{hasAnyResults ? 'Re-Extract Selected' : 'Extract Structured Data'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Category Selector Chips */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-slate-400 uppercase">
              Target Categories ({selectedCategories.length}/{DOCUMENT_EXTRACTION_CATEGORIES.length})
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={selectAllCategories}
              className="font-mono text-[10px] text-cyan-300 hover:underline disabled:opacity-50"
            >
              Select All
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DOCUMENT_EXTRACTION_CATEGORIES.map((cat) => {
              const checked = selectedCategories.includes(cat.value);
              return (
                <button
                  key={cat.value}
                  type="button"
                  disabled={busy}
                  aria-pressed={checked}
                  onClick={() => toggleCategory(cat.value)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                    checked
                      ? 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                      : 'border-white/10 bg-slate-900/65 text-slate-400 hover:text-white'
                  } disabled:opacity-55`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {extraction.errorMessage && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              status === 'PARTIAL' || status === 'COMPLETED'
                ? 'border-amber-400/40 bg-amber-500/12 text-amber-100'
                : 'border-rose-500/40 bg-rose-500/12 text-rose-100'
            }`}
          >
            {status === 'FAILED' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            )}
            <span>{extraction.errorMessage}</span>
          </div>
        )}
      </div>

      {!hasAnyResults ? (
        <div className="rounded-xl border border-white/10 bg-slate-950/60 px-4 py-10 text-center">
          <Database className="mx-auto h-7 w-7 text-slate-600" />
          <p className="mt-2 text-xs text-slate-400">
            Choose categories above and run Structured Extraction to pull verified entities, dates,
            metrics, definitions, action items, tables, and key-value fields.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Status & Meta Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs">
            <PageReferenceChips pages={extraction.sourcePageReferences} label="Source Pages" />
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-400">
              {extraction.model && <span>Model: {extraction.model}</span>}
              {extraction.chunkCount > 0 && <span>Chunks: {extraction.chunkCount}</span>}
              {extraction.extractedAt && <span>Updated: {formatDateTime(extraction.extractedAt)}</span>}
            </div>
          </div>

          {/* A. Entities */}
          <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
              <Users className="h-3.5 w-3.5" />
              <span>Entities ({totalEntities})</span>
            </div>
            {totalEntities === 0 ? (
              <p className="text-xs text-slate-500">No entities found in extracted pages.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {ENTITY_GROUP_LABELS.map(({ key, label }) => {
                  const items = Array.isArray(entities[key]) ? entities[key] : [];
                  if (items.length === 0) return null;
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-2"
                    >
                      <div className="font-mono text-[10px] font-semibold text-cyan-200 uppercase">
                        {label} ({items.length})
                      </div>
                      <div className="space-y-1.5">
                        {items.map((item, idx) => (
                          <div
                            key={`${item.name}-${idx}`}
                            className="rounded-lg border border-white/5 bg-slate-950/75 p-2 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-white">{item.name}</span>
                              <div className="flex items-center gap-1.5">
                                <DocumentStatusBadge value={item.confidence} />
                                <PageReferenceChips pages={item.sourcePages} label="Pg" />
                              </div>
                            </div>
                            <p className="text-[11px] text-slate-400">&ldquo;{item.evidence}&rdquo;</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* B. Dates & Milestones */}
          <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
              <Calendar className="h-3.5 w-3.5" />
              <span>Dates & Milestones ({dates.length})</span>
            </div>
            {dates.length === 0 ? (
              <p className="text-xs text-slate-500">No dates or milestones extracted.</p>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {dates.map((d, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-cyan-200">{d.date}</span>
                      <div className="flex items-center gap-1.5">
                        <DocumentStatusBadge value={d.kind} />
                        <DocumentStatusBadge value={d.confidence} />
                        <span className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                          p.{d.sourcePage}
                        </span>
                      </div>
                    </div>
                    <p className="text-slate-200">
                      {d.deadline || d.milestone || d.event || d.description}
                    </p>
                    <p className="text-[11px] text-slate-400">&ldquo;{d.evidence}&rdquo;</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* C. Numerical & Financial Metrics */}
          <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Metrics & Financials ({metrics.length})</span>
            </div>
            {metrics.length === 0 ? (
              <p className="text-xs text-slate-500">No numerical or financial metrics extracted.</p>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {metrics.map((m, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">{m.metricName}</span>
                      <div className="flex items-center gap-1.5">
                        <DocumentStatusBadge value={m.confidence} />
                        <span className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                          p.{m.sourcePage}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-sm font-bold text-cyan-300">
                      <span>{m.value}</span>
                      {m.unit && <span className="text-xs font-normal text-slate-300">{m.unit}</span>}
                      {m.currency && (
                        <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-200">
                          {m.currency}
                        </span>
                      )}
                      {m.period && (
                        <span className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {m.period}
                        </span>
                      )}
                    </div>
                    {m.context && <p className="text-slate-300">{m.context}</p>}
                    <p className="text-[11px] text-slate-400">&ldquo;{m.evidence}&rdquo;</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* D & E. Definitions & Action Items */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
                <BookMarked className="h-3.5 w-3.5" />
                <span>Definitions ({definitions.length})</span>
              </div>
              {definitions.length === 0 ? (
                <p className="text-xs text-slate-500">No explicit definitions extracted.</p>
              ) : (
                <div className="space-y-2">
                  {definitions.map((d, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-cyan-200">{d.term}</span>
                        <div className="flex items-center gap-1.5">
                          {d.category && (
                            <span className="font-mono text-[10px] text-slate-400">
                              {d.category}
                            </span>
                          )}
                          <DocumentStatusBadge value={d.confidence} />
                          <span className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                            p.{d.sourcePage}
                          </span>
                        </div>
                      </div>
                      <p className="text-slate-200">{d.definition}</p>
                      <p className="text-[11px] text-slate-400">&ldquo;{d.evidence}&rdquo;</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-2.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
                <CheckSquare className="h-3.5 w-3.5" />
                <span>Action Items ({actionItems.length})</span>
              </div>
              {actionItems.length === 0 ? (
                <p className="text-xs text-slate-500">No explicit action items extracted.</p>
              ) : (
                <div className="space-y-2">
                  {actionItems.map((act, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">{act.task}</span>
                        <div className="flex items-center gap-1.5">
                          {act.priority && <DocumentStatusBadge value={act.priority} />}
                          <DocumentStatusBadge value={act.confidence} />
                          <span className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                            p.{act.sourcePage}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3 font-mono text-[10px] text-slate-300">
                        <span>Owner: {act.responsiblePerson || 'Not specified'}</span>
                        <span>Deadline: {act.deadline || 'Not specified'}</span>
                      </div>
                      <p className="text-[11px] text-slate-400">&ldquo;{act.evidence}&rdquo;</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* F. Tables */}
          <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
              <TableIcon className="h-3.5 w-3.5" />
              <span>Extracted Tables ({tables.length})</span>
            </div>
            {tables.length === 0 ? (
              <p className="text-xs text-slate-500">No structured tables extracted.</p>
            ) : (
              <div className="space-y-3">
                {tables.map((tbl, tIdx) => (
                  <div
                    key={tIdx}
                    className="rounded-xl border border-white/10 bg-slate-900/70 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        {tbl.title || `Table ${tIdx + 1}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <DocumentStatusBadge value={tbl.confidence} />
                        <PageReferenceChips pages={tbl.sourcePageReferences} label="Pg" />
                      </div>
                    </div>

                    <div className="jarvis-scroll overflow-x-auto rounded-lg border border-white/10">
                      <table className="w-full border-collapse text-left text-xs">
                        {Array.isArray(tbl.headers) && tbl.headers.length > 0 && (
                          <thead className="bg-cyan-500/12 font-mono text-[11px] text-cyan-200 uppercase">
                            <tr>
                              {tbl.headers.map((h, hIdx) => (
                                <th key={hIdx} className="border-b border-white/10 px-3 py-2">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                        )}
                        <tbody className="divide-y divide-white/10 text-slate-200">
                          {(tbl.rows || []).map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-white/5">
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-slate-400">Evidence: &ldquo;{tbl.evidence}&rdquo;</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* G. Key-Value Pairs */}
          <section className="rounded-xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300 uppercase">
              <KeyRound className="h-3.5 w-3.5" />
              <span>Key-Value Fields ({keyValues.length})</span>
            </div>
            {keyValues.length === 0 ? (
              <p className="text-xs text-slate-500">No key-value pairs extracted.</p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {keyValues.map((kv, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-cyan-300 uppercase">
                        {kv.fieldName}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <DocumentStatusBadge value={kv.confidence} />
                        <span className="rounded border border-cyan-400/30 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                          p.{kv.sourcePage}
                        </span>
                      </div>
                    </div>
                    <div className="font-semibold text-white">{kv.value}</div>
                    <p className="text-[11px] text-slate-400">&ldquo;{kv.evidence}&rdquo;</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
