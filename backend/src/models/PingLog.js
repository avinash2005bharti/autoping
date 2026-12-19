import mongoose from 'mongoose';

const pingLogSchema = new mongoose.Schema(
  {
    monitorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Monitor',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['success', 'failure', 'timeout'],
      required: true,
    },
    statusCode: {
      type: Number,
      default: null,
    },
    responseTime: {
      type: Number,
      required: true,
      min: 0,
    },
    checkedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    errorMessage: {
      type: String,
      default: null,
      maxlength: 500,
    },
    attempt: {
      type: Number,
      default: 1,
      min: 1,
    },
  },
  {
    versionKey: false,
  }
);

pingLogSchema.index({ monitorId: 1, checkedAt: -1 });
pingLogSchema.index({ userId: 1, checkedAt: -1 });
pingLogSchema.index({ monitorId: 1, status: 1, checkedAt: -1 });
pingLogSchema.index({ userId: 1, status: 1, checkedAt: -1 });

export const PingLog = mongoose.model('PingLog', pingLogSchema);
