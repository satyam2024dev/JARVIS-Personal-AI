import mongoose from 'mongoose';

const recentFailureSchema = new mongoose.Schema(
  {
    reminderId: { type: String, required: true },
    message: { type: String, required: true },
    occurredAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const schedulerStateSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'reminder_scheduler',
    },
    isPaused: {
      type: Boolean,
      default: false,
    },
    lastPollAt: {
      type: Date,
      default: null,
    },
    lastRunDurationMs: {
      type: Number,
      default: 0,
    },
    totalExecutedCount: {
      type: Number,
      default: 0,
    },
    totalRecoveredCount: {
      type: Number,
      default: 0,
    },
    totalFailedCount: {
      type: Number,
      default: 0,
    },
    recentFailures: {
      type: [recentFailureSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

const SchedulerState = mongoose.model('SchedulerState', schedulerStateSchema);

export default SchedulerState;
