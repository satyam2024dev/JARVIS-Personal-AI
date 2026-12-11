import mongoose from 'mongoose';

export const PLAN_ITEM_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
export const PLAN_ITEM_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED'];

const dailyPlanItemSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Plan item title is required'],
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 800,
      default: '',
    },
    startTime: {
      type: String,
      trim: true,
      maxlength: 16,
      default: '',
    },
    endTime: {
      type: String,
      trim: true,
      maxlength: 16,
      default: '',
    },
    estimatedMinutes: {
      type: Number,
      min: 5,
      max: 720,
      default: 30,
    },
    priority: {
      type: String,
      enum: PLAN_ITEM_PRIORITIES,
      default: 'MEDIUM',
      uppercase: true,
    },
    status: {
      type: String,
      enum: PLAN_ITEM_STATUSES,
      default: 'PENDING',
      uppercase: true,
    },
    deadline: {
      type: Date,
      default: null,
    },
    linkedTaskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null,
    },
    isAiSuggested: {
      type: Boolean,
      default: false,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: true }
);

const dailyPlanSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    dateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'dateKey must follow YYYY-MM-DD format'],
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Asia/Kolkata',
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 1500,
      default: '',
    },
    items: {
      type: [dailyPlanItemSchema],
      default: [],
    },
    aiRecommendations: {
      focusTheme: { type: String, default: '' },
      suggestedPriorities: {
        type: [
          {
            taskId: { type: String, default: null },
            title: { type: String, required: true },
            suggestedPriority: { type: String, enum: PLAN_ITEM_PRIORITIES },
            reason: { type: String, default: '' },
          },
        ],
        default: [],
      },
      suggestedSchedule: {
        type: [
          {
            title: { type: String, required: true },
            startTime: { type: String, default: '' },
            endTime: { type: String, default: '' },
            estimatedMinutes: { type: Number, default: 30 },
            priority: { type: String, enum: PLAN_ITEM_PRIORITIES, default: 'MEDIUM' },
            notes: { type: String, default: '' },
            linkedTaskId: { type: String, default: null },
          },
        ],
        default: [],
      },
      generatedAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
  }
);

dailyPlanSchema.index({ user: 1, dateKey: 1 }, { unique: true });

dailyPlanSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    userId: this.user.toString(),
    dateKey: this.dateKey,
    timezone: this.timezone || 'Asia/Kolkata',
    summary: this.summary || '',
    items: (this.items || []).map((item) => ({
      id: item._id.toString(),
      title: item.title,
      notes: item.notes || '',
      startTime: item.startTime || '',
      endTime: item.endTime || '',
      estimatedMinutes: item.estimatedMinutes || 30,
      priority: item.priority,
      status: item.status,
      deadline: item.deadline ? item.deadline.toISOString() : null,
      linkedTaskId: item.linkedTaskId ? item.linkedTaskId.toString() : null,
      isAiSuggested: Boolean(item.isAiSuggested),
      completedAt: item.completedAt ? item.completedAt.toISOString() : null,
    })),
    aiRecommendations: {
      focusTheme: this.aiRecommendations?.focusTheme || '',
      suggestedPriorities: this.aiRecommendations?.suggestedPriorities || [],
      suggestedSchedule: this.aiRecommendations?.suggestedSchedule || [],
      generatedAt: this.aiRecommendations?.generatedAt
        ? this.aiRecommendations.generatedAt.toISOString()
        : null,
    },
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const DailyPlan = mongoose.model('DailyPlan', dailyPlanSchema);

export default DailyPlan;
