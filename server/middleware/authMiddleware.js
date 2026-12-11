import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export const AUTH_COOKIE_NAME = 'jarvis_token';

function logAuthStage(req, stage, details = {}) {
  console.info('[Auth diagnostic]', {
    requestId: req.requestId || 'unassigned',
    route: req.path,
    stage,
    ...details,
  });
}

/**
 * Parses the HTTP Cookie header safely into a key-value map.
 */
export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }

  return cookies;
}

/**
 * Verifies the HTTP-only JWT cookie and attaches the authenticated user to req.user.
 */
export async function protect(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[AUTH_COOKIE_NAME];
  logAuthStage(req, 'cookie_received', { cookiePresent: Boolean(token) });

  try {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      logAuthStage(req, 'jwt_configuration_missing');
      return res.status(500).json({
        success: false,
        message: 'Server authentication configuration error',
      });
    }

    if (!token) {
      logAuthStage(req, 'cookie_missing');
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, jwtSecret);
      logAuthStage(req, 'token_verified');
    } catch (err) {
      logAuthStage(req, 'token_verification_failed', { reason: err?.name || 'TokenError' });
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (!decoded || !decoded.sub) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    const user = await User.findById(decoded.sub);
    if (!user) {
      logAuthStage(req, 'user_lookup_failed');
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    req.user = user;
    logAuthStage(req, 'authenticated');
    next();
  } catch (err) {
    logAuthStage(req, 'authentication_lookup_error', { reason: err?.name || 'Error' });
    const databaseUnavailable = /Mongo(Network|ServerSelection|Timeout)/.test(err?.name || '') ||
      ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND'].includes(err?.code);
    return res.status(databaseUnavailable ? 503 : 401).json({
      success: false,
      message: databaseUnavailable
        ? 'Database temporarily unavailable. Please try again shortly.'
        : 'Authentication required',
      ...(databaseUnavailable ? { requestId: req.requestId } : {}),
    });
  }
}

/**
 * Lightweight in-memory fixed-window rate limiter per client IP and route.
 */
export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, message } = {}) {
  const store = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of store.entries()) {
      if (now >= entry.resetAt) {
        store.delete(key);
      }
    }
  }, Math.min(windowMs, 5 * 60 * 1000));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();

    let entry = store.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      store.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        message: message || 'Too many authentication attempts. Please try again later.',
      });
    }

    next();
  };
}
