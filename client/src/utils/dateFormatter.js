const TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/**
 * Decodes accidental numeric/common HTML entities into plain text safely
 * without using DOM innerHTML.
 */
export function decodeHtmlEntities(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    })
    .replace(/&#(\d+);/g, (match, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Parses an ISO string, Date object, or epoch number safely, returning null when invalid.
 */
export function parseValidDate(input) {
  if (input === null || input === undefined || input === '') return null;

  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }

  if (typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (typeof input === 'string') {
    const cleaned = decodeHtmlEntities(input).trim();
    if (!cleaned) return null;
    const d = new Date(cleaned);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  return null;
}

/**
 * Formats a timestamp cleanly as e.g. "10:33 PM". Returns "" if missing/invalid.
 */
export function formatMessageTime(input) {
  const date = parseValidDate(input);
  if (!date) return '';
  return decodeHtmlEntities(TIME_FORMATTER.format(date));
}

/**
 * Formats a full date & time cleanly for history logs, e.g. "Dec 10, 2026, 10:33 PM".
 */
export function formatDateTime(input) {
  const date = parseValidDate(input);
  if (!date) return '';
  return decodeHtmlEntities(DATE_TIME_FORMATTER.format(date));
}
