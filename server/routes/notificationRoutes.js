import express from 'express';
import {
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  streamNotifications,
} from '../controllers/notificationController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const notificationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many notification requests. Please slow down briefly.',
});

router.use(protect, notificationLimiter);

router.get('/', getNotifications);
router.get('/stream', streamNotifications);
router.patch('/read-all', markAllNotificationsRead);
router.patch('/:id/read', markNotificationRead);
router.delete('/:id', deleteNotification);

export default router;
