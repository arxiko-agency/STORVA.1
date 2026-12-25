import { Document, model, Schema } from 'mongoose';
import { createBaseSchemaOptions, TenantScopedDocument, tenantScopedPlugin } from './BaseSchemaOptions';

/** One row per shopper email per store: unsubscribe token, opt-out and send cooldown. */
export interface ICartReminderContact extends Document, TenantScopedDocument {
  email: string;
  token: string;
  optedOutAt: Date | null;
  lastSentAt: Date | null;
}

const schema = new Schema<ICartReminderContact>(
  {
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
    token: { type: String, required: true },
    optedOutAt: { type: Date, default: null },
    lastSentAt: { type: Date, default: null },
  },
  createBaseSchemaOptions<ICartReminderContact>(),
);

schema.plugin(tenantScopedPlugin);
schema.index({ tenantId: 1, email: 1 }, { unique: true });
schema.index({ token: 1 }, { unique: true });

export const CartReminderContactModel = model<ICartReminderContact>('CartReminderContact', schema);
