import { Document, model, Schema } from 'mongoose';
import { createBaseSchemaOptions } from './BaseSchemaOptions';

export interface IWebhookEvent extends Document {
  eventId: string;
  provider: string;
  eventType: string;
  createdAt: Date;
}

const webhookEventSchema = new Schema<IWebhookEvent>(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
  },
  createBaseSchemaOptions<IWebhookEvent>(),
);

export const WebhookEventModel = model<IWebhookEvent>('WebhookEvent', webhookEventSchema);
