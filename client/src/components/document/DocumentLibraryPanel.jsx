import {
  AlertCircle,
  FileText,
  FolderOpen,
  Loader2,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  formatDocumentBytes,
  validateDocumentFileSelection,
} from '../../services/documentService';
import { formatDateTime } from '../../utils/dateFormatter';
import { DocumentStatusBadge } from './DocumentStatusBadge';

const TYPE_FILTERS = ['ALL', 'PDF', 'DOCX', 'TXT'];

export default function DocumentLibraryPanel({
  documents = [],
  selectedId = null,
  isLoading = false,
  isUploading = false,
  uploadProgress = 0,
  fileTypeFilter = 'ALL',
  onFileTypeFilterChange,
  onUploadFile,
  onCancelUpload,
  onSelectDocument,
  onRequestDeleteDocument,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState('');
  const fileInputRef = useRef(null);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (fileTypeFilter !== 'ALL' && doc.fileType !== fileTypeFilter) return false;
      if (!q) return true;
      return (
        String(doc.fileName || '')
          .toLowerCase()
          .includes(q) ||
        String(doc.fileType || '')
          .toLowerCase()
          .includes(q) ||
        String(doc.shortSummary || '')
          .toLowerCase()
          .includes(q)
      );
    });
  }, [documents, fileTypeFilter, searchQuery]);

  const handleFileChosen = async (file) => {
    setValidationError('');
    const validation = validateDocumentFileSelection(file);
    if (!validation.valid) {
      setValidationError(validation.error);
      return;
    }
    await onUploadFile(file);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      await handleFileChosen(file);
    }
  };

  return (
    <div className="space-y-4">
      {/* Upload Card */}
      <div className="glass-panel rounded-2xl border border-cyan-400/20 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] tracking-wider text-cyan-300 uppercase">
            Upload Document
          </span>
          <span className="font-mono text-[10px] text-slate-400">PDF · DOCX · TXT · Max 15 MB</span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !isUploading && fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          aria-label="Upload PDF, DOCX, or TXT document"
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 py-5 text-center transition ${
            isUploading
              ? 'cursor-wait border-cyan-400/40 bg-cyan-500/10'
              : isDragging
                ? 'border-cyan-400 bg-cyan-500/15'
                : 'border-cyan-400/25 bg-slate-950/60 hover:border-cyan-400/50 hover:bg-cyan-500/5'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = '';
              if (chosen) handleFileChosen(chosen);
            }}
            className="hidden"
          />

          {isUploading ? (
            <>
              <Loader2 className="h-6 w-6 animate-spin text-cyan-300" />
              <p className="mt-2 text-xs font-medium text-cyan-100">
                Uploading & Extracting ({uploadProgress}%)...
              </p>
              <div className="mt-2 h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-cyan-400 transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              {onCancelUpload && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancelUpload();
                  }}
                  className="mt-2.5 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 font-mono text-[10px] text-rose-100 transition hover:bg-rose-500/25"
                >
                  Cancel Upload
                </button>
              )}
            </>
          ) : (
            <>
              <UploadCloud className="h-6 w-6 text-cyan-400" />
              <p className="mt-1.5 text-xs font-medium text-white">
                Drop document here or click to browse
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Native extraction, OCR detection & indexing
              </p>
            </>
          )}
        </div>

        {validationError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-[11px] text-rose-100">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
            <span>{validationError}</span>
          </div>
        )}
      </div>

      {/* Library Filter + List */}
      <div className="glass-panel rounded-2xl border border-cyan-400/20 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[11px] tracking-wider text-cyan-300 uppercase">
            <FolderOpen className="h-4 w-4" />
            <span>Document Library ({documents.length})</span>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search filename or summary..."
            aria-label="Search uploaded documents"
            className="w-full rounded-xl border border-white/10 bg-slate-950/80 py-2 pr-3 pl-8 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap gap-1.5">
          {TYPE_FILTERS.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => onFileTypeFilterChange(type)}
              className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] transition ${
                fileTypeFilter === type
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                  : 'border-white/10 bg-slate-950/60 text-slate-400 hover:text-white'
              }`}
            >
              {type}
            </button>
          ))}
        </div>

        {/* Library Items */}
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-cyan-400" />
            Loading document library...
          </div>
        ) : filteredDocuments.length === 0 ? (
          <div className="rounded-xl border border-white/5 bg-slate-950/50 py-8 px-4 text-center">
            <FileText className="mx-auto h-6 w-6 text-slate-600" />
            <p className="mt-2 text-xs text-slate-400">
              {documents.length === 0
                ? 'No documents uploaded yet. Upload a PDF, DOCX, or TXT file above.'
                : 'No documents match your search or file type filter.'}
            </p>
          </div>
        ) : (
          <div className="jarvis-scroll max-h-[460px] space-y-2 overflow-y-auto pr-1">
            {filteredDocuments.map((doc) => {
              const isSelected = selectedId === doc.id;
              return (
                <div
                  key={doc.id}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition ${
                    isSelected
                      ? 'border-cyan-400/60 bg-cyan-500/14 shadow-[0_0_16px_rgba(0,229,255,0.12)]'
                      : 'border-white/10 bg-slate-950/65 hover:border-cyan-400/35'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectDocument(doc.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-blue-400/30 bg-blue-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-blue-200">
                        {doc.fileType}
                      </span>
                      <DocumentStatusBadge value={doc.processingStatus} />
                      {Array.isArray(doc.ocrPageNumbers) && doc.ocrPageNumbers.length > 0 && (
                        <span className="rounded border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] text-amber-200">
                          {doc.ocrPageNumbers.length} OCR pg
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 truncate text-xs font-semibold text-white">
                      {doc.fileName}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-slate-400">
                      <span>{doc.pageCount || 1} pg</span>
                      <span>·</span>
                      <span>{formatDocumentBytes(doc.fileSizeBytes)}</span>
                      <span>·</span>
                      <span>{formatDateTime(doc.createdAt)}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRequestDeleteDocument(doc)}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                    aria-label={`Delete ${doc.fileName}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
