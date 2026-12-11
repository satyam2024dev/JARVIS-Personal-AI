import mongoose from 'mongoose';

export const NOTIFICATION_CATEGORIES = [
  'REMINDER',
  'PLANNER',
  'TASK',
  'ANALYTICS',
  'SYSTEM',
];

export const NOTIFICATION_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Notification title is required'],
      trim: true,
      maxlength: [200, 'Notification title must not exceed 200 characters'],
    },
    message: {
      type: String,
      required: [true, 'Notification message is required'],
      trim: true,
      maxlength: [1000, 'Notification message must not exceed 1000 characters'],
    },
    category: {
      type: String,
      enum: NOTIFICATION_CATEGORIES,
      default: 'SYSTEM',
      uppercase: true,
    },
    priority: {
      type: String,
      enum: NOTIFICATION_PRIORITIES,
      default: 'MEDIUM',
      uppercase: true,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
    dedupeKey: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    relatedReminder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Reminder',
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ user: 1, dedupeKey: 1 }, { unique: true, sparse: true });

notificationSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    userId: this.user.toString(),
    title: this.title,
    message: this.message,
    category: this.category,
    priority: this.priority,
    isRead: Boolean(this.isRead),
    readAt: this.readAt ? this.readAt.toISOString() : null,
    relatedReminder: this.relatedReminder ? this.relatedReminder.toString() : null,
    metadata: this.metadata || {},
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Notification = mongoose.model('Notification', notificationSchema);

export default Notification;
