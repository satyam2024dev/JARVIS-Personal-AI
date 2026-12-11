import express from 'express';
import {
  addPlannerTask,
  deletePlannerTask,
  generatePlan,
  getTodayPlan,
  rescheduleUnfinished,
  updatePlannerTask,
} from '../controllers/plannerController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const plannerMutationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many planner requests. Please slow down briefly.',
});

const plannerAiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many AI plan generation requests. Please wait a minute before regenerating.',
});

router.use(protect);

router.get('/today', getTodayPlan);
router.post('/tasks', plannerMutationLimiter, addPlannerTask);
router.patch('/tasks/:id', plannerMutationLimiter, updatePlannerTask);
router.delete('/tasks/:id', plannerMutationLimiter, deletePlannerTask);
router.post('/generate', plannerAiLimiter, generatePlan);
router.post('/reschedule', plannerAiLimiter, rescheduleUnfinished);

export default router;
