import express from 'express';
import {
  approveAgentTask,
  cancelAgentTaskController,
  createAgentTask,
  getAgentCapabilities,
  getAgentTaskById,
  listAgentTasks,
  rejectAgentTask,
  streamAgentTaskProgress,
} from '../controllers/agentController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const agentRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many agent automation requests. Please slow down briefly.',
});

router.use(protect, agentRateLimiter);

router.get('/capabilities', getAgentCapabilities);
router.post('/tasks', createAgentTask);
router.get('/tasks', listAgentTasks);
router.get('/tasks/:id', getAgentTaskById);
router.get('/tasks/:id/stream', streamAgentTaskProgress);
router.post('/tasks/:id/approve', approveAgentTask);
router.post('/tasks/:id/reject', rejectAgentTask);
router.post('/tasks/:id/cancel', cancelAgentTaskController);

export default router;
