import 'dotenv/config';
import cors from 'cors';
import express from 'express';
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
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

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

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(
  cors({
    origin: CLIENT_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
  })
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

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request body',
    });
  }

  console.error('Unhandled server error:', err);
  return res.status(err?.statusCode || 500).json({
    success: false,
    message:
      process.env.NODE_ENV === 'production'
        ? 'Internal server error'
        : err?.message || 'Internal server error',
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
      console.log(`CORS enabled for origin: ${CLIENT_URL}`);
    });

    const shutdown = () => {
      stopReminderScheduler();
      server.close(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start server because MongoDB connection failed:', err.message);
    process.exit(1);
  }
}

startServer();
