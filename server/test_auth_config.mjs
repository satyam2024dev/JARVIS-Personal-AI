import assert from 'node:assert/strict';
import { getAuthCookieOptions } from './controllers/authController.js';

const priorNodeEnv = process.env.NODE_ENV;
try {
  process.env.NODE_ENV = 'production';
  const production = getAuthCookieOptions();
  assert.equal(production.httpOnly, true);
  assert.equal(production.secure, true);
  assert.equal(production.sameSite, 'none');
  assert.equal(production.path, '/');

  process.env.NODE_ENV = 'development';
  const development = getAuthCookieOptions();
  assert.equal(development.secure, false);
  assert.equal(development.sameSite, 'lax');
  console.log('PASS: Production cross-site auth cookie is HttpOnly/Secure/SameSite=None; local cookie remains Lax');
} finally {
  if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = priorNodeEnv;
}
