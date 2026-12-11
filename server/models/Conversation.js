import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: [true, 'Message role is required'],
    },
    content: {
      type: String,
      required: [true, 'Message content is required'],
      trim: true,
      maxlength: [20000, 'Message content exceeds maximum length'],
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
  },
  { _id: true }
);

const conversationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Conversation title is required'],
      trim: true,
      minlength: [1, 'Title cannot be empty'],
      maxlength: [120, 'Title must not exceed 120 characters'],
      default: 'New Conversation',
    },
    messages: {
      type: [messageSchema],
      default: [],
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

conversationSchema.index({ user: 1, updatedAt: -1 });

conversationSchema.methods.toSummary = function () {
  const lastMsg =
    this.messages && this.messages.length > 0
      ? this.messages[this.messages.length - 1]
      : null;

  return {
    id: this._id.toString(),
    title: this.title,
    messageCount: this.messages ? this.messages.length : 0,
    lastMessagePreview: lastMsg
      ? lastMsg.content.slice(0, 140)
      : '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

conversationSchema.methods.toDetail = function () {
  return {
    id: this._id.toString(),
    title: this.title,
    messageCount: this.messages ? this.messages.length : 0,
    messages: (this.messages || []).map((m) => ({
      id: m._id.toString(),
      role: m.role,
      content: m.content,
      timestamp: m.timestamp,
      metadata: m.metadata || undefined,
    })),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Conversation = mongoose.model('Conversation', conversationSchema);

export default Conversation;
