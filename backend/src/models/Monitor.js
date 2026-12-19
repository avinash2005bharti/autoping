import mongoose from 'mongoose';

const scheduleSchema = new mongoose.Schema(
  {
    startTime: {
      type: String,
      required: true,
      match: [/^\d{2}:\d{2}$/, 'startTime must be in HH:mm format'],
    },
    endTime: {
      type: String,
      required: true,
      match: [/^\d{2}:\d{2}$/, 'endTime must be in HH:mm format'],
    },
    timezone: {
      type: String,
      required: true,
      default: 'Asia/Kolkata',
      trim: true,
    },
    activeDays: {
      type: [Number],
      required: true,
      validate: {
        validator(days) {
          return (
            Array.isArray(days) &&
            days.length > 0 &&
            days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)
          );
        },
        message: 'activeDays must be a non-empty array of ISO weekdays (1=Mon to 7=Sun)',
      },
    },
  },
  { _id: false }
);

const monitorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Website name is required'],
      trim: true,
      minlength: [1, 'Name is required'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    baseUrl: {
      type: String,
      required: [true, 'Website base URL is required'],
      trim: true,
      maxlength: [2048, 'URL cannot exceed 2048 characters'],
    },
    targetUrl: {
      type: String,
      required: [true, 'Health-check endpoint URL is required'],
      trim: true,
      maxlength: [2048, 'URL cannot exceed 2048 characters'],
    },
    method: {
      type: String,
      enum: ['GET', 'HEAD'],
      default: 'GET',
    },
    intervalMinutes: {
      type: Number,
      required: true,
      min: [1, 'Interval must be at least 1 minute'],
      max: [1440, 'Interval cannot exceed 1440 minutes'],
    },
    schedule: {
      type: scheduleSchema,
      required: true,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ['pending', 'up', 'down', 'paused'],
      default: 'pending',
    },
    lastPingAt: {
      type: Date,
      default: null,
    },
    lastSuccessAt: {
      type: Date,
      default: null,
    },
    nextPingAt: {
      type: Date,
      default: null,
    },
    lastResponseTime: {
      type: Number,
      default: null,
    },
    lastStatusCode: {
      type: Number,
      default: null,
    },
    lastErrorMessage: {
      type: String,
      default: null,
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
      min: 0,
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxRetries: {
      type: Number,
      default: 2,
      min: 0,
      max: 5,
    },
    // Worker coordination fields
    lockOwner: {
      type: String,
      default: null,
    },
    lockExpiresAt: {
      type: Date,
      default: null,
    },
    nextJobAt: {
      type: Date,
      default: null,
    },
    // Config version incremented whenever schedule/URL/interval/enabled changes
    version: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.lockOwner;
        delete ret.lockExpiresAt;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Compound index for fast due-job polling by workers
monitorSchema.index({ enabled: 1, nextJobAt: 1, lockExpiresAt: 1 });
// Ownership + sort index for user dashboards
monitorSchema.index({ userId: 1, createdAt: -1 });
// Ownership + enabled status for summary aggregations
monitorSchema.index({ userId: 1, enabled: 1 });

export const Monitor = mongoose.model('Monitor', monitorSchema);
