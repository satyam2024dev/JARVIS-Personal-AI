import apiClient from './apiClient';

export const MAX_DOCUMENT_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_DOCUMENT_EXTENSIONS = ['.pdf', '.docx', '.txt'];

export const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]);

export const DOCUMENT_SUMMARY_TYPES = [
  { value: 'SHORT', label: 'Short', hint: 'Concise high-level overview & key takeaways' },
  { value: 'DETAILED', label: 'Detailed', hint: 'Thorough analysis of arguments, metrics & conclusions' },
  { value: 'SECTION_WISE', label: 'Section-Wise', hint: 'Structured breakdown organized by headings' },
  { value: 'KEY_POINTS', label: 'Key Points', hint: 'Exhaustive facts, dates, terms & action items' },
];

export const DOCUMENT_EXTRACTION_CATEGORIES = [
  { value: 'ENTITIES', label: 'Entities' },
  { value: 'DATES', label: 'Dates & Milestones' },
  { value: 'METRICS', label: 'Metrics & Financials' },
  { value: 'DEFINITIONS', label: 'Definitions' },
  { value: 'ACTION_ITEMS', label: 'Action Items' },
  { value: 'TABLES', label: 'Tables' },
  { value: 'KEY_VALUE', label: 'Key-Value Pairs' },
];

export function formatDocumentBytes(bytes = 0) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractDocumentApiError(err, fallback = 'Document operation failed.') {
  return err?.response?.data?.message || err?.message || fallback;
}

/**
 * Validates file type and 15 MB limit client-side before sending to POST /api/vision/document/upload.
 */
export function validateDocumentFileSelection(file) {
  if (!file) {
    return { valid: false, error: 'Please select a PDF, DOCX, or TXT file.' };
  }

  const name = String(file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_DOCUMENT_EXTENSIONS.some((ext) => name.endsWith(ext));
  const mime = String(file.type || '').toLowerCase();
  const hasAllowedMime = !mime || ALLOWED_DOCUMENT_MIMES.has(mime);

  if (!hasAllowedExt || !hasAllowedMime) {
    return {
      valid: false,
      error: 'Unsupported document format. Please upload a PDF, DOCX, or TXT file.',
    };
  }

  if (typeof file.size === 'number' && file.size <= 0) {
    return { valid: false, error: 'Selected document file is empty (0 bytes).' };
  }

  if (typeof file.size === 'number' && file.size > MAX_DOCUMENT_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `Document exceeds the ${formatDocumentBytes(MAX_DOCUMENT_UPLOAD_BYTES)} maximum upload limit.`,
    };
  }

  return { valid: true, error: '' };
}

export async function uploadDocumentApi({ file, onUploadProgress, signal } = {}) {
  const formData = new FormData();
  formData.append('document', file);

  const { data } = await apiClient.post('/vision/document/upload', formData, {
    headers: { 'Content-Type': undefined },
    timeout: 60000,
    signal,
    onUploadProgress: (progressEvent) => {
      if (!onUploadProgress || !progressEvent.total) return;
      const pct = Math.min(100, Math.round((progressEvent.loaded / progressEvent.total) * 100));
      onUploadProgress(pct);
    },
  });

  return data;
}

export async function listDocumentsApi({ fileType = 'ALL', limit = 40 } = {}) {
  const params = { limit };
  if (fileType && fileType !== 'ALL') {
    params.fileType = fileType;
  }
  const { data } = await apiClient.get('/vision/document', { params });
  return data?.documents || [];
}

export async function getDocumentByIdApi(documentId) {
  const { data } = await apiClient.get(`/vision/document/${documentId}`);
  return data?.document || null;
}

export async function deleteDocumentApi(documentId) {
  const { data } = await apiClient.delete(`/vision/document/${documentId}`);
  return data;
}

export async function runDocumentOcrApi(
  documentId,
  { pages = null, scale = 2.0, language = 'eng' } = {}
) {
  const { data } = await apiClient.post(
    `/vision/document/${documentId}/ocr`,
    { pages, scale, language },
    { timeout: 120000 }
  );
  return data;
}

export async function getDocumentOcrStatusApi(documentId) {
  const { data } = await apiClient.get(`/vision/document/${documentId}/ocr`);
  return data;
}

export async function retryDocumentOcrApi(
  documentId,
  { pages = null, scale = 2.0, language = 'eng' } = {}
) {
  const { data } = await apiClient.post(
    `/vision/document/${documentId}/ocr/retry`,
    { pages, scale, language },
    { timeout: 120000 }
  );
  return data;
}

export async function summarizeDocumentApi(
  documentId,
  { summaryType = 'DETAILED', signal } = {}
) {
  const { data } = await apiClient.post(
    `/vision/document/${documentId}/summarize`,
    { summaryType },
    { timeout: 90000, signal }
  );
  return data;
}

export async function getDocumentSummaryApi(documentId) {
  const { data } = await apiClient.get(`/vision/document/${documentId}/summary`);
  return data;
}

export async function askDocumentQuestionApi(
  documentId,
  { question, conversationHistory = [], signal } = {}
) {
  const { data } = await apiClient.post(
    `/vision/document/${documentId}/ask`,
    { question, conversationHistory },
    { timeout: 45000, signal }
  );
  return data;
}

export async function getDocumentQaHistoryApi(documentId) {
  const { data } = await apiClient.get(`/vision/document/${documentId}/qa/history`);
  return data;
}

export async function clearDocumentQaHistoryApi(documentId) {
  const { data } = await apiClient.delete(`/vision/document/${documentId}/qa/history`);
  return data;
}

export async function extractDocumentStructuredApi(
  documentId,
  { categories, signal } = {}
) {
  const { data } = await apiClient.post(
    `/vision/document/${documentId}/extract`,
    { categories },
    { timeout: 90000, signal }
  );
  return data;
}

export async function getDocumentExtractionApi(documentId) {
  const { data } = await apiClient.get(`/vision/document/${documentId}/extraction`);
  return data;
}

export async function clearDocumentExtractionApi(documentId) {
  const { data } = await apiClient.delete(`/vision/document/${documentId}/extraction`);
  return data;
}
