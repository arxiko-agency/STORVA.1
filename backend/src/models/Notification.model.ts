import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export type NotificationKind =
  | 'new_order'
  | 'order_status'
  | 'order_cancelled'
  | 'payment_update'
  | 'low_stock'
  | 'out_of_stock'
  | 'subscription_expiry'
  | 'store_activity';

export interface INotification extends Document, TenantScopedDocument {
  ownerId: Types.ObjectId;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string | null;
  dedupeKey?: string | null;
  readAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    kind: {
      type: String,
      enum: [
        'new_order',
        'order_status',
        'order_cancelled',
        'payment_update',
        'low_stock',
        'out_of_stock',
        'subscription_expiry',
        'store_activity',
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    link: {
      type: String,
      default: '/notifications',
      trim: true,
      maxlength: 200,
    },
    dedupeKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120,
    },
    readAt: {
      type: Date,
      default: null,
      index: true,
    },
  },
  createBaseSchemaOptions<INotification>(),
);

notificationSchema.plugin(tenantScopedPlugin);
notificationSchema.index({ tenantId: 1, ownerId: 1, createdAt: -1 });
notificationSchema.index({ tenantId: 1, dedupeKey: 1, createdAt: -1 });

export const NotificationModel = model<INotification>('Notification', notificationSchema);
