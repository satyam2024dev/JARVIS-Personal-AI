export const DEFAULT_CORS_ORIGINS = [
  'https://jarvis-frontend-flax.vercel.app',
  'http://localhost:5173',
];

export function parseCorsOrigins(value = process.env.CORS_ORIGINS) {
  const parsed = String(value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return parsed.length > 0 ? [...new Set(parsed)] : [...DEFAULT_CORS_ORIGINS];
}

export function createCorsOptions(origins = parseCorsOrigins()) {
  const allowedOrigins = new Set(origins);
  return {
    origin(origin, callback) {
      // Non-browser requests have no Origin header and are not subject to CORS.
      const allowed = !origin || allowedOrigins.has(origin);
      console.info('[CORS diagnostic]', { origin: origin || '(none)', allowed });
      if (allowed) return callback(null, true);
      return callback(new Error('Origin is not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Accept', 'Authorization', 'Content-Type'],
    optionsSuccessStatus: 204,
  };
}
