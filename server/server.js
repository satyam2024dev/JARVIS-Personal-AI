import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { createCorsOptions, parseCorsOrigins } from './config/corsConfig.js';
import { connectDB, getDBStatus } from './config/db.js';
import { getGeminiModel, isGeminiConfigured } from './config/gemini.js';
import authRoutes from './routes/authRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import memoryRoutes from './routes/memoryRoutes.js';
import agentRoutes from './routes/agentRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import plannerRoutes from './routes/plannerRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import { recoverStaleDocumentJobs } from './services/documentRecoveryService.js';
import { startReminderScheduler, stopReminderScheduler } from './services/reminderSchedulerService.js';

const PORT = Number(process.env.PORT) || 5000;
const CORS_ORIGINS = parseCorsOrigins();

if (!process.env.JWT_SECRET || !process.env.JWT_SECRET.trim()) {
  console.error('FATAL: JWT_SECRET environment variable is missing.');
  process.exit(1);
}

if (!process.env.MONGODB_URI || !process.env.MONGODB_URI.trim()) {
  console.error('FATAL: MONGODB_URI environment variable is missing.');
  process.exit(1);
}

const app = express();

app.disable('x-powered-by');

app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-ID', req.requestId);
  next();
});

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(
  cors(createCorsOptions(CORS_ORIGINS))
);

app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  const database = getDBStatus();
  const isHealthy = database.connected;

  return res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    api: 'online',
    server: 'running',
    database,
    ai: {
      configured: isGeminiConfigured(),
      model: getGeminiModel(),
    },
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/memories', memoryRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/planner', plannerRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/vision', visionRoutes);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'API endpoint not found',
  });
});

app.use((err, req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request body',
    });
  }

  const isCorsRejection = err?.message === 'Origin is not allowed by CORS';
  const isDatabaseUnavailable = /Mongo(Network|ServerSelection|Timeout)/.test(err?.name || '') ||
    ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND'].includes(err?.code);
  console.error('Request failed:', {
    requestId: req.requestId,
    name: err?.name || 'Error',
    code: err?.code,
    status: err?.statusCode,
    category: isCorsRejection ? 'cors' : isDatabaseUnavailable ? 'database' : 'server',
  });
  const statusCode = isCorsRejection ? 403 : isDatabaseUnavailable ? 503 : err?.statusCode || 500;
  const message = isCorsRejection
    ? 'Request origin is not allowed'
    : isDatabaseUnavailable
      ? 'Database temporarily unavailable. Please try again shortly.'
      : 'Internal server error';
  return res.status(statusCode).json({
    success: false,
    message,
    requestId: req.requestId,
  });
});

async function startServer() {
  try {
    await connectDB();
    await recoverStaleDocumentJobs().catch((err) =>
      console.warn('[Startup] Stale document job recovery skipped:', err?.message)
    );
    startReminderScheduler();
    const server = app.listen(PORT, () => {
      console.log(`JARVIS API server listening on http://localhost:${PORT}`);
      console.log(`CORS enabled for origins: ${CORS_ORIGINS.join(', ')}`);
    });

    const shutdown = () => {
      stopReminderScheduler();
      server.close(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start server because MongoDB connection failed:', {
      name: err?.name || 'Error',
      code: err?.code,
    });
    process.exit(1);
  }
}

startServer();
