import assert from 'node:assert/strict';
import cors from 'cors';
import express from 'express';
import { createCorsOptions, parseCorsOrigins } from './config/corsConfig.js';

const FRONTEND = 'https://jarvis-frontend-flax.vercel.app';
const LOCAL = 'http://localhost:5173';
const origins = parseCorsOrigins(` ${FRONTEND} , ${LOCAL} `);
assert.deepEqual(origins, [FRONTEND, LOCAL], 'CORS_ORIGINS trims and parses comma-separated origins');
assert.deepEqual(parseCorsOrigins(' , '), [FRONTEND, LOCAL], 'empty configuration preserves the explicit deployment and local origins');

const app = express();
app.use(cors(createCorsOptions(origins)));
let authReached = false;
app.use('/api/private', (_req, res) => {
  authReached = true;
  res.status(401).json({ message: 'Authentication required' });
});
app.use((err, _req, res, _next) => res.status(500).json({ message: err.message }));
const server = await new Promise((resolve) => {
  const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
});

try {
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  for (const origin of [FRONTEND, LOCAL]) {
    const response = await fetch(`${baseUrl}/api/private`, { headers: { Origin: origin } });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  }

  const rejected = await fetch(`${baseUrl}/api/private`, {
    headers: { Origin: 'https://untrusted.example' },
  });
  assert.equal(rejected.headers.get('access-control-allow-origin'), null,
    'Unlisted origins must not receive Access-Control-Allow-Origin');

  authReached = false;
  const preflight = await fetch(`${baseUrl}/api/private`, {
    method: 'OPTIONS',
    headers: {
      Origin: FRONTEND,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), FRONTEND);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
  assert.match(preflight.headers.get('access-control-allow-methods') || '', /POST/);
  assert.match(preflight.headers.get('access-control-allow-headers') || '', /authorization/i);
  assert.match(preflight.headers.get('access-control-allow-headers') || '', /content-type/i);
  assert.equal(authReached, false, 'CORS middleware must finish preflight before protected route middleware');
  console.log('PASS: CORS_ORIGINS parsing, allowed/rejected origins, credentials, and preflight-before-auth');
} finally {
  await new Promise((resolve) => server.close(resolve));
}
