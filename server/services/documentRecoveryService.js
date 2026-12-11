import DocumentRecord from '../models/DocumentRecord.js';

export const DEFAULT_DOCUMENT_LOCK_LEASE_MS = 5 * 60 * 1000;

/**
 * Resets orphaned PROCESSING job locks left behind if the server restarted mid-job,
 * so affected documents can be safely retried without returning permanent 409 errors.
 */
export async function recoverStaleDocumentJobs({ staleAfterMs = 0 } = {}) {
  const cutoff = new Date(Date.now() - Math.max(0, Number(staleAfterMs) || 0));
  const restartMessage = 'Job interrupted by server restart or lock expiration and can be retried.';

  const ocrFilter =
    staleAfterMs > 0
      ? { 'ocrJob.status': 'PROCESSING', 'ocrJob.startedAt': { $lt: cutoff } }
      : { 'ocrJob.status': 'PROCESSING' };
  const sumFilter =
    staleAfterMs > 0
      ? { 'summary.status': 'PROCESSING', 'summary.startedAt': { $lt: cutoff } }
      : { 'summary.status': 'PROCESSING' };
  const extFilter =
    staleAfterMs > 0
      ? { 'structuredExtraction.status': 'PROCESSING', 'structuredExtraction.startedAt': { $lt: cutoff } }
      : { 'structuredExtraction.status': 'PROCESSING' };

  const [ocrRes, sumRes, extRes] = await Promise.all([
    DocumentRecord.updateMany(ocrFilter, {
      $set: {
        'ocrJob.status': 'FAILED',
        'ocrJob.completedAt': new Date(),
        'ocrJob.errorMessage': restartMessage,
      },
    }),
    DocumentRecord.updateMany(sumFilter, {
      $set: {
        'summary.status': 'FAILED',
        'summary.errorMessage': restartMessage,
      },
    }),
    DocumentRecord.updateMany(extFilter, {
      $set: {
        'structuredExtraction.status': 'FAILED',
        'structuredExtraction.errorMessage': restartMessage,
      },
    }),
  ]);

  return {
    ocrRecovered: ocrRes.modifiedCount || 0,
    summaryRecovered: sumRes.modifiedCount || 0,
    extractionRecovered: extRes.modifiedCount || 0,
  };
}
