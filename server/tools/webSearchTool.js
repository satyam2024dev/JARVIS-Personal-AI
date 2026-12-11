const SEARCH_TIMEOUT_MS = 10000;

function isSafeHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const webSearchToolDefinition = {
  name: 'web_search',
  description:
    'Search the live web using Tavily for up-to-date facts, news, documentation, or current events. Never fabricate URLs.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search query string (2 to 300 characters).',
      },
      maxResults: {
        type: 'integer',
        description: 'Maximum number of results to retrieve (1 to 5, default 5).',
      },
    },
    required: ['query'],
    additionalProperties: false,
  },
  getStatusText: () => 'Searching the web...',
  timeoutMs: 12000,
  async execute(args = {}, context = {}) {
    const apiKey = process.env.WEB_SEARCH_API_KEY ? process.env.WEB_SEARCH_API_KEY.trim() : '';
    if (!apiKey) {
      return {
        success: false,
        configured: false,
        error:
          'Web search is not configured on the server because WEB_SEARCH_API_KEY is missing in server/.env.',
      };
    }

    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (query.length < 2 || query.length > 300) {
      return {
        success: false,
        error: 'Search query must be between 2 and 300 characters.',
      };
    }

    const rawMax = Number.isInteger(args.maxResults) ? args.maxResults : 5;
    const maxResults = Math.min(5, Math.max(1, rawMax));

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Web search request timed out')),
      SEARCH_TIMEOUT_MS
    );
    const onAbort = () => controller.abort(context.signal?.reason);
    if (context.signal) {
      if (context.signal.aborted) {
        clearTimeout(timer);
        controller.abort(context.signal.reason);
      } else {
        context.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    try {
      const response = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          search_depth: 'basic',
          max_results: maxResults,
          include_answer: false,
        }),
        signal: controller.signal,
      });

      if (response.status === 429) {
        return {
          success: false,
          error: 'Web search rate limit exceeded. Please wait a moment and try again.',
        };
      }

      if (response.status === 401 || response.status === 403) {
        return {
          success: false,
          error: 'Web search provider authentication failed. Check WEB_SEARCH_API_KEY.',
        };
      }

      if (!response.ok) {
        return {
          success: false,
          error: `Web search provider returned HTTP ${response.status}.`,
        };
      }

      const data = await response.json();
      const rawResults = Array.isArray(data?.results) ? data.results : [];

      const results = rawResults
        .filter((item) => isSafeHttpUrl(item?.url))
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title : 'Untitled',
          summary: typeof item.content === 'string' ? item.content.slice(0, 600) : '',
          url: item.url,
          publishedDate: item.published_date || null,
        }));

      return {
        success: true,
        configured: true,
        query,
        resultCount: results.length,
        results,
      };
    } catch (err) {
      if (err?.name === 'AbortError' && context.signal?.aborted) {
        throw err;
      }
      return {
        success: false,
        error: err?.message || 'Unable to complete web search right now.',
      };
    } finally {
      clearTimeout(timer);
      if (context.signal) context.signal.removeEventListener('abort', onAbort);
    }
  },
};
