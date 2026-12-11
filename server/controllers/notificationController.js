import mongoose from 'mongoose';
import Notification, { NOTIFICATION_CATEGORIES } from '../models/Notification.js';
import { notificationEvents } from '../services/notificationService.js';

/**
 * GET /api/notifications
 * Query params: ?unreadOnly=true, ?category=, ?limit=50
 */
export async function getNotifications(req, res, next) {
  try {
    const { unreadOnly, category, limit = '50' } = req.query || {};
    const filter = { user: req.user._id };

    if (unreadOnly === 'true') {
      filter.isRead = false;
    }

    if (category && String(category).trim().toUpperCase() !== 'ALL') {
      const cat = String(category).trim().toUpperCase();
      if (!NOTIFICATION_CATEGORIES.includes(cat)) {
        return res.status(400).json({
          success: false,
          message: `Invalid category. Allowed: ${NOTIFICATION_CATEGORIES.join(', ')}`,
        });
      }
      filter.category = cat;
    }

    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));

    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(safeLimit),
      Notification.countDocuments({ user: req.user._id, isRead: false }),
    ]);

    return res.status(200).json({
      success: true,
      count: notifications.length,
      unreadCount,
      notifications: notifications.map((n) => n.toSafeJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/notifications/:id/read
 */
export async function markNotificationRead(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID' });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    const unreadCount = await Notification.countDocuments({
      user: req.user._id,
      isRead: false,
    });

    return res.status(200).json({
      success: true,
      unreadCount,
      notification: updated.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/notifications/read-all
 */
export async function markAllNotificationsRead(req, res, next) {
  try {
    const result = await Notification.updateMany(
      { user: req.user._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );

    return res.status(200).json({
      success: true,
      modifiedCount: result.modifiedCount ?? 0,
      unreadCount: 0,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/notifications/:id
 */
export async function deleteNotification(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID' });
    }

    const deleted = await Notification.findOneAndDelete({ _id: id, user: req.user._id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    const unreadCount = await Notification.countDocuments({
      user: req.user._id,
      isRead: false,
    });

    return res.status(200).json({
      success: true,
      id: deleted._id.toString(),
      unreadCount,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/notifications/stream
 * Real-time SSE stream pushing persistent notifications & unread badge counts.
 */
export async function streamNotifications(req, res) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const unreadCount = await Notification.countDocuments({
    user: req.user._id,
    isRead: false,
  }).catch(() => 0);

  res.write(`event: connected\ndata: ${JSON.stringify({ unreadCount })}\n\n`);

  const channel = `user:${req.user._id.toString()}`;
  const listener = (evt) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${evt.event}\ndata: ${JSON.stringify(evt.data)}\n\n`);
  };

  notificationEvents.on(channel, listener);

  const keepAlive = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    notificationEvents.removeListener(channel, listener);
  });
}
