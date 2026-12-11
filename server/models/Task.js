import mongoose from 'mongoose';

export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];
export const TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED'];

const taskSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      minlength: [1, 'Task title cannot be empty'],
      maxlength: [160, 'Task title must not exceed 160 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Task description must not exceed 1000 characters'],
      default: '',
    },
    dueDate: {
      type: Date,
      default: null,
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: 'MEDIUM',
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'PENDING',
    },
    completedAt: {
      type: Date,
      default: null,
    },
    estimatedMinutes: {
      type: Number,
      min: 5,
      max: 720,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

taskSchema.index({ user: 1, status: 1, dueDate: 1 });
taskSchema.index({ user: 1, priority: 1 });

taskSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    title: this.title,
    description: this.description || '',
    dueDate: this.dueDate ? this.dueDate.toISOString() : null,
    priority: this.priority,
    status: this.status,
    completedAt: this.completedAt ? this.completedAt.toISOString() : null,
    estimatedMinutes: this.estimatedMinutes ?? null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Task = mongoose.model('Task', taskSchema);

export default Task;
