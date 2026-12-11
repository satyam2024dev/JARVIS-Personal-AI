import express from 'express';
import {
  getAnalyticsDaily,
  getAnalyticsMonthly,
  getAnalyticsOverview,
  getAnalyticsWeekly,
} from '../controllers/analyticsController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const analyticsLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many analytics requests. Please slow down briefly.',
});

router.use(protect, analyticsLimiter);

router.get('/overview', getAnalyticsOverview);
router.get('/daily', getAnalyticsDaily);
router.get('/weekly', getAnalyticsWeekly);
router.get('/monthly', getAnalyticsMonthly);

export default router;
