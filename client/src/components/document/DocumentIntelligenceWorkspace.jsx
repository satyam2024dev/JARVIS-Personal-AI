import {
  AlertCircle,
  Database,
  FileText,
  LayoutDashboard,
  Loader2,
  MessageSquare,
  ScanText,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAssistant } from '../../hooks/useAssistant';
import {
  askDocumentQuestionApi,
  clearDocumentExtractionApi,
  clearDocumentQaHistoryApi,
  deleteDocumentApi,
  extractDocumentApiError,
  extractDocumentStructuredApi,
  getDocumentByIdApi,
  getDocumentExtractionApi,
  getDocumentOcrStatusApi,
  getDocumentQaHistoryApi,
  getDocumentSummaryApi,
  listDocumentsApi,
  retryDocumentOcrApi,
  runDocumentOcrApi,
  summarizeDocumentApi,
  uploadDocumentApi,
} from '../../services/documentService';
import DocumentExtractionTab from './DocumentExtractionTab';
import DocumentLibraryPanel from './DocumentLibraryPanel';
import DocumentOcrTab from './DocumentOcrTab';
import DocumentOverviewTab from './DocumentOverviewTab';
import DocumentQaTab from './DocumentQaTab';
import { DocumentConfirmModal, DocumentStatusBadge } from './DocumentStatusBadge';
import DocumentSummaryTab from './DocumentSummaryTab';

const WORKSPACE_TABS = [
  { id: 'OVERVIEW', label: 'Overview', icon: LayoutDashboard },
  { id: 'OCR', label: 'OCR & Extracted Text', icon: ScanText },
  { id: 'SUMMARY', label: 'AI Summary', icon: Sparkles },
  { id: 'QA', label: 'Ask Document', icon: MessageSquare },
  { id: 'EXTRACTION', label: 'Structured Data', icon: Database },
];

export default function DocumentIntelligenceWorkspace() {
  const { pushToast } = useAssistant();

  const [documents, setDocuments] = useState([]);
  const [fileTypeFilter, setFileTypeFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState(null);
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [activeTab, setActiveTab] = useState('OVERVIEW');

  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [ocrStatusData, setOcrStatusData] = useState(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [isAskingQa, setIsAskingQa] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);

  const [confirmAction, setConfirmAction] = useState(null); // { type: 'DELETE_DOC'|'CLEAR_QA'|'RESET_EXTRACTION', payload? }
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);
  const [error, setError] = useState('');

  const uploadAbortRef = useRef(null);
  const summaryAbortRef = useRef(null);
  const qaAbortRef = useRef(null);
  const extractionAbortRef = useRef(null);
  const activeSelectIdRef = useRef(null);
  const ocrStatusFetchedForIdRef = useRef(null);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
      summaryAbortRef.current?.abort();
      qaAbortRef.current?.abort();
      extractionAbortRef.current?.abort();
    };
  }, []);

  const refreshLibrary = useCallback(async (typeFilter = fileTypeFilter) => {
    try {
      const docs = await listDocumentsApi({ fileType: typeFilter });
      setDocuments(docs);
      return docs;
    } catch (err) {
      setError(extractDocumentApiError(err, 'Unable to load document library.'));
      return [];
    } finally {
      setIsLoadingLibrary(false);
    }
  }, [fileTypeFilter]);

  useEffect(() => {
    let active = true;
    async function loadDocs() {
      try {
        const docs = await listDocumentsApi({ fileType: fileTypeFilter });
        if (active) setDocuments(docs);
      } catch (err) {
        if (active) setError(extractDocumentApiError(err, 'Unable to load document library.'));
      } finally {
        if (active) setIsLoadingLibrary(false);
      }
    }
    loadDocs();
    return () => {
      active = false;
    };
  }, [fileTypeFilter]);

  const handleFileTypeFilterChange = (nextType) => {
    if (nextType === fileTypeFilter) return;
    setIsLoadingLibrary(true);
    setFileTypeFilter(nextType);
  };

  const selectDocument = async (docId) => {
    if (!docId || (activeSelectIdRef.current === docId && selectedDoc?.id === docId)) {
      return;
    }
    summaryAbortRef.current?.abort();
    qaAbortRef.current?.abort();
    extractionAbortRef.current?.abort();
    activeSelectIdRef.current = docId;
    ocrStatusFetchedForIdRef.current = null;
    setSelectedId(docId);
    setOcrStatusData(null);
    setIsLoadingDoc(true);
    setError('');

    try {
      const detail = await getDocumentByIdApi(docId);
      if (activeSelectIdRef.current === docId) {
        setSelectedDoc(detail);
      }
    } catch (err) {
      setError(extractDocumentApiError(err, 'Unable to load selected document details.'));
    } finally {
      if (activeSelectIdRef.current === docId) {
        setIsLoadingDoc(false);
      }
    }
  };

  const handleUploadFile = async (file) => {
    if (isUploading) return;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setIsUploading(true);
    setUploadProgress(0);
    setError('');

    try {
      const res = await uploadDocumentApi({
        file,
        signal: controller.signal,
        onUploadProgress: (pct) => setUploadProgress(pct),
      });
      if (res?.document) {
        activeSelectIdRef.current = res.document.id;
        ocrStatusFetchedForIdRef.current = null;
        setSelectedId(res.document.id);
        setSelectedDoc(res.document);
        setOcrStatusData(null);
        setActiveTab('OVERVIEW');
      }
      await refreshLibrary();
      pushToast({
        title: 'Document Ready',
        message: `${file.name} extracted cleanly.`,
        category: 'VISION',
      });
    } catch (err) {
      if (err?.code === 'ERR_CANCELED') {
        setError('Document upload cancelled.');
      } else {
        setError(extractDocumentApiError(err, 'Document upload or extraction failed.'));
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleRefreshOcrStatus = async ({ preserveError = false } = {}) => {
    const targetId = selectedId;
    if (!targetId) return;
    if (!preserveError) setError('');
    try {
      const status = await getDocumentOcrStatusApi(targetId);
      if (activeSelectIdRef.current === targetId) {
        ocrStatusFetchedForIdRef.current = targetId;
        setOcrStatusData(status);
      }
    } catch (err) {
      if (!preserveError) {
        setError(extractDocumentApiError(err, 'Unable to fetch OCR status.'));
      }
    }
  };

  useEffect(() => {
    if (
      activeTab === 'OCR' &&
      selectedId &&
      ocrStatusFetchedForIdRef.current !== selectedId
    ) {
      let active = true;
      getDocumentOcrStatusApi(selectedId)
        .then((status) => {
          if (active && activeSelectIdRef.current === selectedId) {
            ocrStatusFetchedForIdRef.current = selectedId;
            setOcrStatusData(status);
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [activeTab, selectedId]);

  const handleRefreshTabData = async (tabName) => {
    if (!selectedId) return;
    setError('');
    try {
      if (tabName === 'SUMMARY') {
        const res = await getDocumentSummaryApi(selectedId);
        if (res?.summary) {
          setSelectedDoc((prev) => (prev ? { ...prev, summary: res.summary } : prev));
        }
      } else if (tabName === 'QA') {
        const res = await getDocumentQaHistoryApi(selectedId);
        if (Array.isArray(res?.history)) {
          setSelectedDoc((prev) => (prev ? { ...prev, qaHistory: res.history } : prev));
        }
      } else if (tabName === 'EXTRACTION') {
        const res = await getDocumentExtractionApi(selectedId);
        if (res?.structuredExtraction) {
          setSelectedDoc((prev) =>
            prev ? { ...prev, structuredExtraction: res.structuredExtraction } : prev
          );
        }
      }
    } catch (err) {
      setError(extractDocumentApiError(err, 'Unable to refresh document data.'));
    }
  };

  const handleStartOcr = async () => {
    if (!selectedDoc?.id || isRunningOcr) return;
    setIsRunningOcr(true);
    setError('');
    try {
      const res = await runDocumentOcrApi(selectedDoc.id);
      if (res?.document) setSelectedDoc(res.document);
      await handleRefreshOcrStatus();
      await refreshLibrary();
      pushToast({
        title: res?.skipped ? 'OCR Skipped' : 'OCR Complete',
        message: res?.reason || `OCR finished for ${selectedDoc.fileName}.`,
        category: 'VISION',
      });
    } catch (err) {
      setError(extractDocumentApiError(err, 'OCR processing failed.'));
      await handleRefreshOcrStatus({ preserveError: true });
    } finally {
      setIsRunningOcr(false);
    }
  };

  const handleRetryOcr = async () => {
    if (!selectedDoc?.id || isRunningOcr) return;
    setIsRunningOcr(true);
    setError('');
    try {
      const res = await retryDocumentOcrApi(selectedDoc.id);
      if (res?.document) setSelectedDoc(res.document);
      await handleRefreshOcrStatus();
      await refreshLibrary();
    } catch (err) {
      setError(extractDocumentApiError(err, 'OCR retry failed.'));
      await handleRefreshOcrStatus({ preserveError: true });
    } finally {
      setIsRunningOcr(false);
    }
  };

  const handleGenerateSummary = async (summaryType) => {
    if (!selectedDoc?.id || isSummarizing) return;
    summaryAbortRef.current?.abort();
    const controller = new AbortController();
    summaryAbortRef.current = controller;

    setIsSummarizing(true);
    setError('');
    try {
      const res = await summarizeDocumentApi(selectedDoc.id, {
        summaryType,
        signal: controller.signal,
      });
      if (res?.document) {
        setSelectedDoc(res.document);
      } else if (res?.summary) {
        setSelectedDoc((prev) => (prev ? { ...prev, summary: res.summary } : prev));
      }
      await refreshLibrary();
      pushToast({
        title: 'Summary Generated',
        message: `${summaryType} summary complete.`,
        category: 'VISION',
      });
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') {
        setError(extractDocumentApiError(err, 'Document summarization failed.'));
        // Sync saved state (may include preserved previous summary + error note)
        getDocumentByIdApi(selectedDoc.id).then((d) => d && setSelectedDoc(d)).catch(() => {});
      }
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleAskQuestion = async (question, conversationHistory) => {
    if (!selectedDoc?.id || isAskingQa) return false;
    qaAbortRef.current?.abort();
    const controller = new AbortController();
    qaAbortRef.current = controller;

    setIsAskingQa(true);
    setError('');
    try {
      const res = await askDocumentQuestionApi(selectedDoc.id, {
        question,
        conversationHistory,
        signal: controller.signal,
      });
      if (res?.qaEntry) {
        setSelectedDoc((prev) =>
          prev
            ? {
                ...prev,
                qaHistory: [...(prev.qaHistory || []), res.qaEntry].slice(-25),
              }
            : prev
        );
      }
      await refreshLibrary();
      return true;
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') {
        setError(extractDocumentApiError(err, 'Failed to answer document question.'));
      }
      return false;
    } finally {
      setIsAskingQa(false);
    }
  };

  const handleRunExtraction = async (categories) => {
    if (!selectedDoc?.id || isExtracting) return;
    extractionAbortRef.current?.abort();
    const controller = new AbortController();
    extractionAbortRef.current = controller;

    setIsExtracting(true);
    setError('');
    try {
      const res = await extractDocumentStructuredApi(selectedDoc.id, {
        categories,
        signal: controller.signal,
      });
      if (res?.document) {
        setSelectedDoc(res.document);
      } else if (res?.structuredExtraction) {
        setSelectedDoc((prev) =>
          prev ? { ...prev, structuredExtraction: res.structuredExtraction } : prev
        );
      }
      await refreshLibrary();
      pushToast({
        title: 'Structured Extraction Complete',
        message: `Extracted ${categories.length} category set(s).`,
        category: 'VISION',
      });
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') {
        setError(extractDocumentApiError(err, 'Structured document extraction failed.'));
        getDocumentByIdApi(selectedDoc.id).then((d) => d && setSelectedDoc(d)).catch(() => {});
      }
    } finally {
      setIsExtracting(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || isConfirmBusy) return;
    setIsConfirmBusy(true);
    setError('');

    try {
      if (confirmAction.type === 'DELETE_DOC' && confirmAction.doc) {
        const targetId = confirmAction.doc.id;
        await deleteDocumentApi(targetId);
        if (selectedId === targetId) {
          activeSelectIdRef.current = null;
          setSelectedId(null);
          setSelectedDoc(null);
          setOcrStatusData(null);
        }
        await refreshLibrary();
      } else if (confirmAction.type === 'CLEAR_QA' && selectedDoc?.id) {
        await clearDocumentQaHistoryApi(selectedDoc.id);
        setSelectedDoc((prev) => (prev ? { ...prev, qaHistory: [], qaExchanges: [] } : prev));
        await refreshLibrary();
      } else if (confirmAction.type === 'RESET_EXTRACTION' && selectedDoc?.id) {
        const res = await clearDocumentExtractionApi(selectedDoc.id);
        setSelectedDoc((prev) =>
          prev ? { ...prev, structuredExtraction: res.structuredExtraction } : prev
        );
        await refreshLibrary();
      }
      setConfirmAction(null);
    } catch (err) {
      setError(extractDocumentApiError(err, 'Action could not be completed.'));
    } finally {
      setIsConfirmBusy(false);
    }
  };

  const confirmDialogConfig = (() => {
    if (!confirmAction) return { open: false, title: '', description: '', confirmLabel: 'Confirm' };
    if (confirmAction.type === 'DELETE_DOC') {
      return {
        open: true,
        title: 'Delete Document?',
        description: `Permanently delete "${confirmAction.doc?.fileName}" along with its OCR data, summaries, Q&A history, and structured extractions?`,
        confirmLabel: 'Delete Document',
      };
    }
    if (confirmAction.type === 'CLEAR_QA') {
      return {
        open: true,
        title: 'Clear Q&A History?',
        description: `Remove all saved question-answer exchanges for "${selectedDoc?.fileName}"?`,
        confirmLabel: 'Clear History',
      };
    }
    return {
      open: true,
      title: 'Reset Structured Extraction?',
      description: `Clear all extracted entities, dates, metrics, definitions, action items, tables, and key-value records for "${selectedDoc?.fileName}"?`,
      confirmLabel: 'Reset Data',
    };
  })();

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
            <span>{error}</span>
          </span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss document error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Upload + Document Library (4 cols) */}
        <div className="min-w-0 lg:col-span-4">
          <DocumentLibraryPanel
            documents={documents}
            selectedId={selectedId}
            isLoading={isLoadingLibrary}
            isUploading={isUploading}
            uploadProgress={uploadProgress}
            fileTypeFilter={fileTypeFilter}
            onFileTypeFilterChange={handleFileTypeFilterChange}
            onUploadFile={handleUploadFile}
            onCancelUpload={handleCancelUpload}
            onSelectDocument={selectDocument}
            onRequestDeleteDocument={(doc) => setConfirmAction({ type: 'DELETE_DOC', doc })}
          />
        </div>

        {/* Right: Unified 5-Tab Document Workspace (8 cols) */}
        <div className="min-w-0 lg:col-span-8">
          <div className="glass-panel rounded-2xl border border-cyan-400/20 p-5 space-y-4">
            {isLoadingDoc ? (
              <div className="flex items-center justify-center py-20 text-xs text-slate-300">
                <Loader2 className="mr-2.5 h-5 w-5 animate-spin text-cyan-400" />
                Loading document intelligence workspace...
              </div>
            ) : !selectedDoc ? (
              <div className="py-16 text-center space-y-2.5">
                <FileText className="mx-auto h-10 w-10 text-cyan-400/50" />
                <h2 className="font-display text-lg font-bold text-white uppercase">
                  Document Intelligence Workspace
                </h2>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-400">
                  Upload a PDF, DOCX, or TXT document or choose an existing item from your Document
                  Library to run OCR, generate AI summaries, ask grounded questions, and extract
                  structured records.
                </p>
              </div>
            ) : (
              <>
                {/* Selected Document Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-blue-400/35 bg-blue-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-200">
                        {selectedDoc.fileType}
                      </span>
                      <DocumentStatusBadge value={selectedDoc.processingStatus} />
                      <h2 className="truncate font-display text-lg font-bold text-white">
                        {selectedDoc.fileName}
                      </h2>
                    </div>
                  </div>
                </div>

                {/* Responsive Workspace Sub-Tabs */}
                <div
                  role="tablist"
                  aria-label="Document workspace sections"
                  className="jarvis-scroll flex gap-1.5 overflow-x-auto rounded-xl border border-white/10 bg-slate-950/70 p-1"
                >
                  {WORKSPACE_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[11px] transition ${
                          isActive
                            ? 'bg-cyan-500/25 font-semibold text-cyan-100'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Active Workspace Tab Panel */}
                <div>
                  {activeTab === 'OVERVIEW' && (
                    <DocumentOverviewTab
                      document={selectedDoc}
                      onSwitchTab={setActiveTab}
                    />
                  )}
                  {activeTab === 'OCR' && (
                    <DocumentOcrTab
                      document={selectedDoc}
                      ocrStatusData={ocrStatusData}
                      isRunningOcr={isRunningOcr}
                      onStartOcr={handleStartOcr}
                      onRetryOcr={handleRetryOcr}
                      onRefreshOcrStatus={() => handleRefreshOcrStatus()}
                    />
                  )}
                  {activeTab === 'SUMMARY' && (
                    <DocumentSummaryTab
                      document={selectedDoc}
                      isSummarizing={isSummarizing}
                      onGenerateSummary={handleGenerateSummary}
                      onRefreshSummary={() => handleRefreshTabData('SUMMARY')}
                    />
                  )}
                  {activeTab === 'QA' && (
                    <DocumentQaTab
                      document={selectedDoc}
                      qaHistory={selectedDoc.qaHistory || []}
                      isAsking={isAskingQa}
                      onAskQuestion={handleAskQuestion}
                      onRequestClearHistory={() => setConfirmAction({ type: 'CLEAR_QA' })}
                      onRefreshHistory={() => handleRefreshTabData('QA')}
                    />
                  )}
                  {activeTab === 'EXTRACTION' && (
                    <DocumentExtractionTab
                      document={selectedDoc}
                      isExtracting={isExtracting}
                      onRunExtraction={handleRunExtraction}
                      onRequestResetExtraction={() => setConfirmAction({ type: 'RESET_EXTRACTION' })}
                      onRefreshExtraction={() => handleRefreshTabData('EXTRACTION')}
                    />
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <DocumentConfirmModal
        open={confirmDialogConfig.open}
        title={confirmDialogConfig.title}
        description={confirmDialogConfig.description}
        confirmLabel={confirmDialogConfig.confirmLabel}
        isBusy={isConfirmBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirmedAction}
      />
    </div>
  );
}
