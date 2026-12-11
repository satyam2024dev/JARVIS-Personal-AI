import { defaultUrlTransform } from 'react-markdown';

/**
 * Unescapes Markdown delimiters outside code spans/blocks when an LLM
 * outputs escaped formatting such as `\*\*Node.js\*\*` or `\#\#\# Heading`.
 */
function unescapeProseMarkdown(segment) {
  return (
    segment
      // Escaped headings at line start: `\#\#\# Title` or `\### Title` -> `### Title`
      .replace(/^([ \t]*)(?:\\#)+/gm, (match, indent) => {
        const count = (match.match(/#/g) || []).length;
        return `${indent}${'#'.repeat(count)}`;
      })
      // Escaped blockquotes at line start: `\>` -> `>`
      .replace(/^([ \t]*)\\>/gm, '$1>')
      // Escaped unordered list markers at line start: `\- ` or `\+ ` or `\* `
      .replace(/^([ \t]*)\\([-+*])([ \t]+)/gm, '$1$2$3')
      // Escaped ordered list markers at line start: `1\. ` -> `1. `
      .replace(/^([ \t]*\d+)\\\.([ \t]+)/gm, '$1.$2')
      // Escaped bold/italic/strikethrough delimiters: `\*\*`, `\*`, `\_\_`, `\_`, `\~\~`
      .replace(/\\(\*)/g, '$1')
      .replace(/\\(_)/g, '$1')
      .replace(/\\(~)/g, '$1')
  );
}

/**
 * Normalizes Markdown text while preserving fenced code blocks (including
 * unclosed fenced blocks during streaming) and inline code spans untouched.
 */
export function normalizeMarkdownContent(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';

  // Match fenced code blocks (closed or unclosed at EOF during streaming) or inline code spans
  const codePattern = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`+[^`\n]*`+)/g;

  let result = '';
  let lastIndex = 0;

  for (const match of rawText.matchAll(codePattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      result += unescapeProseMarkdown(rawText.slice(lastIndex, idx));
    }
    result += match[0];
    lastIndex = idx + match[0].length;
  }

  if (lastIndex < rawText.length) {
    result += unescapeProseMarkdown(rawText.slice(lastIndex));
  }

  return result;
}

/**
 * Allows only safe link protocols (http, https, mailto, relative/hash anchors).
 */
export function sanitizeMarkdownUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }

  const transformed = defaultUrlTransform(trimmed);
  if (!transformed) return '';

  try {
    const parsed = new URL(transformed, 'https://example.invalid');
    if (['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
      return transformed;
    }
  } catch {
    return '';
  }

  return '';
}
