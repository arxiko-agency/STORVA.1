import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export interface INotificationDelivery extends Document, TenantScopedDocument {
  ownerId: Types.ObjectId;
  channel: 'email';
  kind: string;
  recipient: string;
  subject: string;
  status: 'sent' | 'skipped' | 'failed';
  error?: string | null;
  sentAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationDeliverySchema = new Schema<INotificationDelivery>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    channel: {
      type: String,
      enum: ['email'],
      default: 'email',
      required: true,
    },
    kind: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    recipient: {
      type: String,
      required: true,
      trim: true,
      maxlength: 254,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    status: {
      type: String,
      enum: ['sent', 'skipped', 'failed'],
      required: true,
    },
    error: {
      type: String,
      default: null,
      maxlength: 300,
    },
    sentAt: {
      type: Date,
      default: null,
    },
  },
  createBaseSchemaOptions<INotificationDelivery>(),
);

notificationDeliverySchema.plugin(tenantScopedPlugin);
notificationDeliverySchema.index({ tenantId: 1, createdAt: -1 });

export const NotificationDeliveryModel = model<INotificationDelivery>(
  'NotificationDelivery',
  notificationDeliverySchema,
);
