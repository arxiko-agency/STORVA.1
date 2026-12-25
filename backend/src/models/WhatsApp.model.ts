import { model, Schema } from 'mongoose';

const link = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, unique: true },
    phone: { type: String },
    code: { type: String },
    codeExpiresAt: { type: Date },
    lang: { type: String, enum: ['en', 'ml', 'manglish'], default: 'en' },
    draft: {
      type: { imageUrl: String, name: String, description: String, price: Number },
      default: null,
      _id: false,
    },
  },
  { timestamps: true },
);
// One phone number can belong to only one store.
link.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });

const seen = new Schema({
  _id: { type: String, required: true }, // WhatsApp message id
  at: { type: Date, default: Date.now, expires: 7 * 24 * 3600 },
});

export const WhatsAppLinkModel = model('WhatsAppLink', link);
export const WhatsAppMessageModel = model('WhatsAppMessage', seen);
