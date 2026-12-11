import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanText,
} from 'lucide-react';
import { useState } from 'react';
import { formatDateTime } from '../../utils/dateFormatter';
import { DocumentStatusBadge } from './DocumentStatusBadge';

export default function DocumentOcrTab({
  document,
  ocrStatusData = null,
  isRunningOcr = false,
  onStartOcr,
  onRetryOcr,
  onRefreshOcrStatus,
}) {
  const [expandedPages, setExpandedPages] = useState({});

  if (!document) return null;

  const isPdf = document.fileType === 'PDF';
  const ocrJob = ocrStatusData?.ocrJob || document.ocrJob || { status: 'IDLE' };
  const ocrPageNumbers = ocrStatusData?.ocrPageNumbers || document.ocrPageNumbers || [];
  const docPages = Array.isArray(document.pages) ? document.pages : [];
  const statusPagesMap = new Map(
    (ocrStatusData?.pages || []).map((p) => [p.pageNumber, p])
  );

  const mergedPages = docPages.map((p) => ({
    ...p,
    ...(statusPagesMap.get(p.pageNumber) || {}),
  }));

  const failedPages = mergedPages.filter((p) => p.ocrStatus === 'FAILED');
  const pendingOcrPages = mergedPages.filter((p) => p.needsOcr && p.ocrStatus === 'PENDING');
  const canStartOcr = isPdf && ocrPageNumbers.length > 0 && !isRunningOcr && ocrJob.status !== 'PROCESSING';
  const canRetryOcr =
    isPdf &&
    (ocrStatusData?.canRetry || failedPages.length > 0 || pendingOcrPages.length > 0) &&
    !isRunningOcr &&
    ocrJob.status !== 'PROCESSING';

  const togglePage = (pageNum) => {
    setExpandedPages((prev) => ({ ...prev, [pageNum]: !prev[pageNum] }));
  };

  return (
    <div className="space-y-4">
      {/* OCR Control Strip */}
      <div className="space-y-3 rounded-xl border border-[#303030] bg-[#171717] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ScanText className="h-4 w-4 text-[#10A37F]" />
              <span className="font-mono text-xs font-semibold text-[#F5F5F5] uppercase">
                OCR & Page Extraction
              </span>
              <DocumentStatusBadge value={ocrJob.status || 'IDLE'} />
            </div>
            <p className="mt-1 text-xs text-[#A3A3A3]">
              {!isPdf
                ? `${document.fileType} text was extracted natively; OCR applies only to scanned PDF pages.`
                : ocrPageNumbers.length > 0
                  ? `${ocrPageNumbers.length} page(s) flagged for OCR: [${ocrPageNumbers.join(', ')}].`
                  : 'All PDF pages already contain sufficient native extractable text.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPdf && (
              <>
                <button
                  type="button"
                  onClick={onRefreshOcrStatus}
                  disabled={isRunningOcr}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#F5F5F5] transition hover:bg-[#303030] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh Status</span>
                </button>

                <button
                  type="button"
                  onClick={onStartOcr}
                  disabled={!canStartOcr}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#10A37F] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#0E8F70] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isRunningOcr ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ScanText className="h-3.5 w-3.5" />
                  )}
                  <span>{isRunningOcr ? 'Running OCR...' : 'Start OCR'}</span>
                </button>

                {(failedPages.length > 0 || pendingOcrPages.length > 0 || ocrStatusData?.canRetry) && (
                  <button
                    type="button"
                    onClick={onRetryOcr}
                    disabled={!canRetryOcr}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-3 py-1.5 text-xs font-medium text-amber-100 transition hover:bg-[#F59E0B]/25 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retry Failed / Pending</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Real OCR Job Progress Counters */}
        {ocrJob.totalTargetPages > 0 && (
          <div className="flex flex-wrap items-center gap-4 border-t border-[#303030] pt-2.5 font-mono text-[11px] text-[#A3A3A3]">
            <span>Target Pages: {ocrJob.totalTargetPages}</span>
            <span className="text-[#10A37F]">Completed: {ocrJob.completedPages || 0}</span>
            {ocrJob.failedPages > 0 && (
              <span className="text-[#EF4444]">Failed: {ocrJob.failedPages}</span>
            )}
            {ocrJob.completedAt && (
              <span className="text-[#737373]">
                Finished: {formatDateTime(ocrJob.completedAt)}
              </span>
            )}
          </div>
        )}

        {ocrJob.errorMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-2 text-xs text-red-100">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>{ocrJob.errorMessage}</span>
          </div>
        )}
      </div>

      {/* Page-level Breakdown */}
      <div className="space-y-2.5">
        <div className="font-mono text-[11px] text-[#10A37F] uppercase">
          Page-by-Page Extracted Content ({mergedPages.length})
        </div>

        {mergedPages.length === 0 ? (
          <div className="rounded-xl border border-[#303030] bg-[#171717] p-6 text-center text-xs text-[#A3A3A3]">
            No page records available for this document.
          </div>
        ) : (
          mergedPages.map((page) => {
            const isExpanded = Boolean(expandedPages[page.pageNumber]);
            const displayContent = page.text || page.textPreview || '';

            return (
              <div
                key={page.pageNumber}
                className="space-y-2 rounded-xl border border-[#303030] bg-[#171717] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#10A37F]/35 bg-[#10A37F]/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#10A37F]">
                      Page {page.pageNumber}
                    </span>
                    <DocumentStatusBadge value={page.extractionMethod || 'TEXT'} />
                    {page.needsOcr && (
                      <DocumentStatusBadge value={page.ocrStatus || 'PENDING'} prefix="OCR" />
                    )}
                    {page.ocrConfidence !== null && page.ocrConfidence !== undefined && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#10A37F]/30 bg-[#10A37F]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#10A37F]">
                        <CheckCircle2 className="h-3 w-3" />
                        {Math.round(page.ocrConfidence)}% conf
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-[#A3A3A3]">
                      {page.charCount || 0} chars
                    </span>
                    {page.ocrDurationMs && (
                      <span className="font-mono text-[10px] text-[#737373]">
                        ({page.ocrDurationMs} ms)
                      </span>
                    )}
                  </div>

                  {displayContent && (
                    <button
                      type="button"
                      onClick={() => togglePage(page.pageNumber)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#303030] bg-[#262626] px-2 py-1 font-mono text-[10px] text-[#A3A3A3] transition hover:text-[#F5F5F5]"
                    >
                      {isExpanded ? (
                        <>
                          <span>Collapse</span>
                          <ChevronUp className="h-3 w-3" />
                        </>
                      ) : (
                        <>
                          <span>View Text</span>
                          <ChevronDown className="h-3 w-3" />
                        </>
                      )}
                    </button>
                  )}
                </div>

                {page.ocrError && (
                  <p className="text-xs text-red-300">OCR Error: {page.ocrError}</p>
                )}

                {displayContent ? (
                  <pre
                    className={`jarvis-scroll overflow-x-auto rounded-lg border border-[#303030] bg-[#111111] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[#F5F5F5] ${
                      isExpanded ? 'max-h-[420px] overflow-y-auto' : 'max-h-24 overflow-hidden'
                    }`}
                  >
                    {displayContent}
                  </pre>
                ) : (
                  <p className="text-xs italic text-[#737373]">
                    No extractable text on this page yet.
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
