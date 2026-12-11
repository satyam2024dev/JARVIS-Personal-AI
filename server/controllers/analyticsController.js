import {
  getDailyProductivity,
  getMonthlyProductivity,
  getProductivityOverview,
  getWeeklyProductivity,
} from '../services/analyticsService.js';
import { isValidTimezone } from '../utils/timezoneUtils.js';

function validateTzParam(req, res) {
  const { timezone } = req.query || {};
  if (timezone && !isValidTimezone(timezone)) {
    res.status(400).json({ success: false, message: `Invalid timezone "${timezone}"` });
    return false;
  }
  return true;
}

/**
 * GET /api/analytics/overview
 */
export async function getAnalyticsOverview(req, res, next) {
  try {
    if (!validateTzParam(req, res)) return undefined;
    const overview = await getProductivityOverview({
      userId: req.user._id,
      timezone: req.query?.timezone,
    });
    return res.status(200).json({ success: true, overview });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/analytics/daily?days=14
 */
export async function getAnalyticsDaily(req, res, next) {
  try {
    if (!validateTzParam(req, res)) return undefined;
    const data = await getDailyProductivity({
      userId: req.user._id,
      days: req.query?.days,
      timezone: req.query?.timezone,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/analytics/weekly?weeks=8
 */
export async function getAnalyticsWeekly(req, res, next) {
  try {
    if (!validateTzParam(req, res)) return undefined;
    const data = await getWeeklyProductivity({
      userId: req.user._id,
      weeks: req.query?.weeks,
      timezone: req.query?.timezone,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/analytics/monthly?months=6
 */
export async function getAnalyticsMonthly(req, res, next) {
  try {
    if (!validateTzParam(req, res)) return undefined;
    const data = await getMonthlyProductivity({
      userId: req.user._id,
      months: req.query?.months,
      timezone: req.query?.timezone,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}
