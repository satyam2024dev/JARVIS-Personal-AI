import mongoose from 'mongoose';

export const AGENT_TASK_STATUSES = [
  'PENDING',
  'PLANNING',
  'WAITING_APPROVAL',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
];

export const AGENT_STEP_STATUSES = [
  'PENDING',
  'WAITING_APPROVAL',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'SKIPPED',
  'CANCELLED',
];

export const RISK_LEVELS = ['READ_ONLY', 'LOW_RISK', 'MODERATE_RISK', 'HIGH_RISK'];

export const TASK_APPROVAL_STATUSES = [
  'NOT_REQUIRED',
  'PENDING',
  'APPROVED',
  'REJECTED',
  'PARTIAL',
];

export const STEP_APPROVAL_STATUSES = [
  'AUTO_APPROVED',
  'PENDING',
  'APPROVED',
  'REJECTED',
];

const executionStepSchema = new mongoose.Schema(
  {
    stepIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    toolName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    arguments: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    riskLevel: {
      type: String,
      enum: RISK_LEVELS,
      required: true,
    },
    requiresApproval: {
      type: Boolean,
      default: false,
    },
    approvalStatus: {
      type: String,
      enum: STEP_APPROVAL_STATUSES,
      default: 'AUTO_APPROVED',
    },
    approvalReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    status: {
      type: String,
      enum: AGENT_STEP_STATUSES,
      default: 'PENDING',
    },
    result: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const agentTaskSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    description: {
      type: String,
      required: [true, 'Task description is required'],
      trim: true,
      minlength: [2, 'Task description must be at least 2 characters'],
      maxlength: [1000, 'Task description must not exceed 1000 characters'],
    },
    plan: {
      summary: {
        type: String,
        trim: true,
        default: '',
      },
      estimatedSteps: {
        type: Number,
        default: 0,
      },
      memoryContextUsed: {
        type: [String],
        default: [],
      },
    },
    steps: {
      type: [executionStepSchema],
      default: [],
    },
    toolNames: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: AGENT_TASK_STATUSES,
      default: 'PENDING',
    },
    approvalStatus: {
      type: String,
      enum: TASK_APPROVAL_STATUSES,
      default: 'NOT_REQUIRED',
    },
    currentStepIndex: {
      type: Number,
      default: 0,
    },
    results: {
      summary: {
        type: String,
        default: '',
      },
      finalOutput: {
        type: String,
        default: '',
      },
      stepOutputs: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
      },
    },
    error: {
      code: {
        type: String,
        default: null,
      },
      message: {
        type: String,
        default: null,
      },
      failedStepIndex: {
        type: Number,
        default: null,
      },
    },
    metadata: {
      source: {
        type: String,
        enum: ['TEXT', 'VOICE'],
        default: 'TEXT',
      },
      totalToolCalls: {
        type: Number,
        default: 0,
      },
      executionTimeMs: {
        type: Number,
        default: 0,
      },
      preferredWorkspaceUsed: {
        type: String,
        default: null,
      },
      preferredToolsUsed: {
        type: [String],
        default: [],
      },
    },
  },
  {
    timestamps: true,
  }
);

agentTaskSchema.index({ user: 1, updatedAt: -1 });
agentTaskSchema.index({ user: 1, status: 1 });

agentTaskSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    userId: this.user.toString(),
    description: this.description,
    plan: {
      summary: this.plan?.summary || '',
      estimatedSteps: this.plan?.estimatedSteps || 0,
      memoryContextUsed: Array.isArray(this.plan?.memoryContextUsed)
        ? this.plan.memoryContextUsed
        : [],
    },
    steps: (this.steps || []).map((s) => ({
      stepIndex: s.stepIndex,
      title: s.title,
      toolName: s.toolName,
      arguments: s.arguments || {},
      riskLevel: s.riskLevel,
      requiresApproval: Boolean(s.requiresApproval),
      approvalStatus: s.approvalStatus,
      approvalReason: s.approvalReason || '',
      status: s.status,
      result: s.result ?? null,
      error: s.error ?? null,
      startedAt: s.startedAt || null,
      completedAt: s.completedAt || null,
    })),
    toolNames: Array.isArray(this.toolNames) ? this.toolNames : [],
    status: this.status,
    approvalStatus: this.approvalStatus,
    currentStepIndex: this.currentStepIndex ?? 0,
    results: {
      summary: this.results?.summary || '',
      finalOutput: this.results?.finalOutput || '',
      stepOutputs: Array.isArray(this.results?.stepOutputs) ? this.results.stepOutputs : [],
    },
    error: this.error?.message
      ? {
          code: this.error.code || 'AGENT_ERROR',
          message: this.error.message,
          failedStepIndex: this.error.failedStepIndex ?? null,
        }
      : null,
    metadata: {
      source: this.metadata?.source || 'TEXT',
      totalToolCalls: this.metadata?.totalToolCalls || 0,
      executionTimeMs: this.metadata?.executionTimeMs || 0,
      preferredWorkspaceUsed: this.metadata?.preferredWorkspaceUsed || null,
      preferredToolsUsed: Array.isArray(this.metadata?.preferredToolsUsed)
        ? this.metadata.preferredToolsUsed
        : [],
    },
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const AgentTask = mongoose.model('AgentTask', agentTaskSchema);

export default AgentTask;
