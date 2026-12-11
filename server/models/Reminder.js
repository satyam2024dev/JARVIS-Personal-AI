import mongoose from 'mongoose';

export const REMINDER_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
export const REMINDER_RECURRENCES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'];
export const REMINDER_STATUSES = ['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'];
export const REMINDER_CATEGORIES = [
  'GENERAL',
  'WORK',
  'STUDY',
  'HEALTH',
  'PERSONAL',
  'PROJECT',
  'FINANCE',
];

const executionHistoryEntrySchema = new mongoose.Schema(
  {
    triggeredAt: { type: Date, required: true },
    scheduledFor: { type: Date, required: true },
    status: {
      type: String,
      enum: ['SENT', 'RECOVERED', 'FAILED'],
      required: true,
    },
    error: { type: String, default: null },
    notificationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Notification',
      default: null,
    },
  },
  { _id: false }
);

const reminderSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Reminder title is required'],
      trim: true,
      minlength: [1, 'Reminder title cannot be empty'],
      maxlength: [180, 'Reminder title must not exceed 180 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Reminder description must not exceed 1000 characters'],
      default: '',
    },
    category: {
      type: String,
      enum: REMINDER_CATEGORIES,
      default: 'GENERAL',
      uppercase: true,
    },
    priority: {
      type: String,
      enum: REMINDER_PRIORITIES,
      default: 'MEDIUM',
      uppercase: true,
    },
    dueAt: {
      type: Date,
      required: [true, 'Reminder due date/time is required'],
    },
    nextTriggerAt: {
      type: Date,
      default: null,
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Asia/Kolkata',
    },
    recurrence: {
      type: String,
      enum: REMINDER_RECURRENCES,
      default: 'NONE',
      uppercase: true,
    },
    recurrenceConfig: {
      hour: { type: Number, min: 0, max: 23, default: null },
      minute: { type: Number, min: 0, max: 59, default: null },
      dayOfWeek: { type: Number, min: 0, max: 6, default: null }, // 0=Sun..6=Sat
      dayOfMonth: { type: Number, min: 1, max: 31, default: null },
    },
    status: {
      type: String,
      enum: REMINDER_STATUSES,
      default: 'ACTIVE',
      uppercase: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    lastTriggeredAt: {
      type: Date,
      default: null,
    },
    lockedUntil: {
      type: Date,
      default: null,
    },
    lockOwner: {
      type: String,
      default: null,
    },
    triggerCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    executionHistory: {
      type: [executionHistoryEntrySchema],
      default: [],
    },
    sourceText: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

reminderSchema.index({ user: 1, status: 1, dueAt: 1 });
reminderSchema.index({ status: 1, nextTriggerAt: 1, lockedUntil: 1 });
reminderSchema.index({ user: 1, category: 1 });

reminderSchema.methods.toSafeJSON = function () {
  const now = Date.now();
  const dueMs = this.dueAt ? this.dueAt.getTime() : null;
  const isOverdue =
    this.status === 'ACTIVE' &&
    dueMs !== null &&
    dueMs < now &&
    this.lastTriggeredAt === null;

  return {
    id: this._id.toString(),
    userId: this.user.toString(),
    title: this.title,
    description: this.description || '',
    category: this.category,
    priority: this.priority,
    dueAt: this.dueAt ? this.dueAt.toISOString() : null,
    nextTriggerAt: this.nextTriggerAt ? this.nextTriggerAt.toISOString() : null,
    timezone: this.timezone || 'Asia/Kolkata',
    recurrence: this.recurrence,
    recurrenceConfig: this.recurrenceConfig || {},
    status: this.status,
    isOverdue,
    completedAt: this.completedAt ? this.completedAt.toISOString() : null,
    lastTriggeredAt: this.lastTriggeredAt ? this.lastTriggeredAt.toISOString() : null,
    triggerCount: this.triggerCount || 0,
    executionHistory: Array.isArray(this.executionHistory) ? this.executionHistory.slice(-10) : [],
    sourceText: this.sourceText || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Reminder = mongoose.model('Reminder', reminderSchema);

export default Reminder;
