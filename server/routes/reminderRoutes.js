import express from 'express';
import {
  completeReminder,
  createReminder,
  deleteReminder,
  getReminderById,
  getReminderSchedulerStatus,
  getReminders,
  pauseReminderScheduler,
  resumeReminderScheduler,
  updateReminder,
} from '../controllers/reminderController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const reminderLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many reminder requests. Please slow down briefly.',
});

router.use(protect, reminderLimiter);

router.get('/scheduler/status', getReminderSchedulerStatus);
router.post('/scheduler/pause', pauseReminderScheduler);
router.post('/scheduler/resume', resumeReminderScheduler);

router.get('/', getReminders);
router.post('/', createReminder);
router.get('/:id', getReminderById);
router.patch('/:id', updateReminder);
router.patch('/:id/complete', completeReminder);
router.delete('/:id', deleteReminder);

export default router;
