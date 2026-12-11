import { EventEmitter } from 'node:events';
import Notification from '../models/Notification.js';

export const notificationEvents = new EventEmitter();
notificationEvents.setMaxListeners(200);

export function emitUserNotification(userId, eventName, payload) {
  notificationEvents.emit(`user:${userId.toString()}`, {
    event: eventName,
    data: payload,
  });
}

/**
 * Creates a persistent notification cleanly, guaranteeing idempotency via `dedupeKey`.
 * Never creates duplicates even under concurrent execution or server restart recovery.
 */
export async function createPersistentNotification({
  userId,
  title,
  message,
  category = 'SYSTEM',
  priority = 'MEDIUM',
  dedupeKey = null,
  relatedReminderId = null,
  metadata = {},
}) {
  if (!userId) {
    throw new Error('userId is required to create a notification');
  }

  const normalizedDedupe =
    typeof dedupeKey === 'string' && dedupeKey.trim() ? dedupeKey.trim().slice(0, 200) : undefined;

  if (normalizedDedupe) {
    const existing = await Notification.findOne({ user: userId, dedupeKey: normalizedDedupe });
    if (existing) {
      return { notification: existing, created: false };
    }
  }

  try {
    const doc = await Notification.create({
      user: userId,
      title: String(title || 'Notification').trim().slice(0, 200),
      message: String(message || '').trim().slice(0, 1000) || String(title || 'Notification'),
      category: String(category || 'SYSTEM').toUpperCase(),
      priority: String(priority || 'MEDIUM').toUpperCase(),
      isRead: false,
      dedupeKey: normalizedDedupe,
      relatedReminder: relatedReminderId || null,
      metadata: metadata || {},
    });

    const json = doc.toSafeJSON();
    const unreadCount = await Notification.countDocuments({ user: userId, isRead: false });
    emitUserNotification(userId, 'notification', { notification: json, unreadCount });

    return { notification: doc, created: true };
  } catch (err) {
    // Handle E11000 duplicate key race cleanly
    if (err?.code === 11000 && normalizedDedupe) {
      const existing = await Notification.findOne({ user: userId, dedupeKey: normalizedDedupe });
      if (existing) {
        return { notification: existing, created: false };
      }
    }
    throw err;
  }
}
