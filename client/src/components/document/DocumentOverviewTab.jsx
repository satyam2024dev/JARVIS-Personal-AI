import {
  BookOpen,
  Database,
  FileSearch,
  ListTree,
  MessageSquare,
  ScanText,
  Sparkles,
} from 'lucide-react';
import { formatDocumentBytes } from '../../services/documentService';
import { formatDateTime } from '../../utils/dateFormatter';
import { DocumentStatusBadge } from './DocumentStatusBadge';

export default function DocumentOverviewTab({ document, onSwitchTab }) {
  if (!document) return null;

  const ocrNeededCount = Array.isArray(document.ocrPageNumbers)
    ? document.ocrPageNumbers.length
    : 0;
  const qaCount = Array.isArray(document.qaHistory) ? document.qaHistory.length : 0;
  const sectionCount = Array.isArray(document.sections) ? document.sections.length : 0;
  const tableCount = Array.isArray(document.tables) ? document.tables.length : 0;

  return (
    <div className="space-y-5">
      {/* Header Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#303030] bg-[#171717] p-3.5">
          <div className="font-mono text-[10px] text-[#737373] uppercase">Format & Size</div>
          <div className="mt-1 flex items-center gap-2 text-sm font-semibold text-[#F5F5F5]">
            <span>{document.fileType}</span>
            <span className="text-[#737373]">·</span>
            <span>{formatDocumentBytes(document.fileSizeBytes)}</span>
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#A3A3A3]">
            {document.pageCount || 1} page(s)
          </div>
        </div>

        <div className="rounded-xl border border-[#303030] bg-[#171717] p-3.5">
          <div className="font-mono text-[10px] text-[#737373] uppercase">Extraction State</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <DocumentStatusBadge value={document.processingStatus} />
            <DocumentStatusBadge value={document.extractionStatus} />
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#A3A3A3]">
            Uploaded {formatDateTime(document.createdAt)}
          </div>
        </div>

        <div className="rounded-xl border border-[#303030] bg-[#171717] p-3.5">
          <div className="font-mono text-[10px] text-[#737373] uppercase">OCR & Structure</div>
          <div className="mt-1 text-sm font-semibold text-[#F5F5F5]">
            {ocrNeededCount > 0 ? `${ocrNeededCount} scanned page(s)` : 'Native text ready'}
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#A3A3A3]">
            {sectionCount} heading(s) · {tableCount} table(s)
          </div>
        </div>

        <div className="rounded-xl border border-[#303030] bg-[#171717] p-3.5">
          <div className="font-mono text-[10px] text-[#737373] uppercase">AI Pipelines</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <DocumentStatusBadge value={document.summary?.status || 'IDLE'} prefix="Sum" />
            <DocumentStatusBadge value={document.structuredExtraction?.status || 'IDLE'} prefix="Ext" />
          </div>
          <div className="mt-1 font-mono text-[10px] text-[#A3A3A3]">{qaCount} Q&A turn(s)</div>
        </div>
      </div>

      {/* Quick Action Cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onSwitchTab('OCR')}
          className="flex items-start gap-3 rounded-xl border border-[#303030] bg-[#171717] p-4 text-left transition hover:border-[#10A37F]/60 hover:bg-[#262626]/50"
        >
          <ScanText className="mt-0.5 h-5 w-5 shrink-0 text-[#10A37F]" />
          <div>
            <div className="text-xs font-semibold text-[#F5F5F5]">OCR & Extracted Pages</div>
            <p className="mt-0.5 text-[11px] text-[#A3A3A3]">
              {ocrNeededCount > 0
                ? `${ocrNeededCount} page(s) flagged for OCR recognition. View progress or start OCR.`
                : 'Inspect page-by-page extracted native and OCR text.'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab('SUMMARY')}
          className="flex items-start gap-3 rounded-xl border border-[#303030] bg-[#171717] p-4 text-left transition hover:border-[#10A37F]/60 hover:bg-[#262626]/50"
        >
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#10A37F]" />
          <div>
            <div className="text-xs font-semibold text-[#F5F5F5]">AI Summary Modes</div>
            <p className="mt-0.5 text-[11px] text-[#A3A3A3]">
              Generate Short, Detailed, Section-Wise, or Key-Points hierarchical summaries.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab('QA')}
          className="flex items-start gap-3 rounded-xl border border-[#303030] bg-[#171717] p-4 text-left transition hover:border-[#10A37F]/60 hover:bg-[#262626]/50"
        >
          <MessageSquare className="mt-0.5 h-5 w-5 shrink-0 text-[#10A37F]" />
          <div>
            <div className="text-xs font-semibold text-[#F5F5F5]">Ask Document Q&A</div>
            <p className="mt-0.5 text-[11px] text-[#A3A3A3]">
              Ask grounded questions with citations, evidence quotes, and follow-up context.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab('EXTRACTION')}
          className="flex items-start gap-3 rounded-xl border border-[#303030] bg-[#171717] p-4 text-left transition hover:border-[#10A37F]/60 hover:bg-[#262626]/50"
        >
          <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#10A37F]" />
          <div>
            <div className="text-xs font-semibold text-[#F5F5F5]">Structured Data Extraction</div>
            <p className="mt-0.5 text-[11px] text-[#A3A3A3]">
              Extract verified entities, dates, metrics, definitions, action items, tables & KVs.
            </p>
          </div>
        </button>
      </div>

      {/* Document Outline & Metadata */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2.5 rounded-xl border border-[#303030] bg-[#171717] p-4">
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#10A37F] uppercase">
            <ListTree className="h-3.5 w-3.5" />
            <span>Detected Headings ({sectionCount})</span>
          </div>
          {sectionCount === 0 ? (
            <p className="text-xs text-[#737373]">No explicit headings extracted.</p>
          ) : (
            <ul className="jarvis-scroll max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs text-[#A3A3A3]">
              {document.sections.map((sec, idx) => (
                <li
                  key={`${sec.heading}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#303030] bg-[#262626]/60 px-2.5 py-1.5"
                >
                  <span className="truncate">{sec.heading}</span>
                  {sec.pageNumber && (
                    <span className="shrink-0 font-mono text-[10px] text-[#10A37F]">
                      p.{sec.pageNumber}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2.5 rounded-xl border border-[#303030] bg-[#171717] p-4">
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#10A37F] uppercase">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Document Metadata</span>
          </div>
          {document.metadata && Object.keys(document.metadata).length > 0 ? (
            <dl className="grid grid-cols-1 gap-1.5 text-xs">
              {Object.entries(document.metadata)
                .filter(([, val]) => val !== null && val !== undefined && val !== '')
                .slice(0, 10)
                .map(([key, val]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#303030] bg-[#262626]/60 px-2.5 py-1.5"
                  >
                    <dt className="font-mono text-[10px] text-[#737373] uppercase">{key}</dt>
                    <dd className="truncate text-right text-[#F5F5F5]">{String(val)}</dd>
                  </div>
                ))}
            </dl>
          ) : (
            <div className="flex items-center gap-2 text-xs text-[#737373]">
              <FileSearch className="h-4 w-4" />
              <span>No embedded file metadata present.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
