import { model, Schema } from 'mongoose';

const schema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    period: { type: String, required: true }, // YYYY-MM (UTC)
    used: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.index({ ownerId: 1, period: 1 }, { unique: true });

export const AiUsageModel = model('AiUsage', schema);
