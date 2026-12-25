import { Document, model, Schema, Types } from 'mongoose';
import { createBaseSchemaOptions } from './BaseSchemaOptions';

export interface INotificationPreference extends Document {
  ownerId: Types.ObjectId;
  newOrderInApp: boolean;
  orderAlerts: boolean;
  lowStockInApp: boolean;
  lowStockEmail: boolean;
  lowStockThreshold: number;
  customerEmailUpdates: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const notificationPreferenceSchema = new Schema<INotificationPreference>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    newOrderInApp: { type: Boolean, default: true },
    orderAlerts: { type: Boolean, default: true },
    lowStockInApp: { type: Boolean, default: true },
    lowStockEmail: { type: Boolean, default: false },
    lowStockThreshold: { type: Number, default: 5, min: 0, max: 10000 },
    customerEmailUpdates: { type: Boolean, default: true },
  },
  createBaseSchemaOptions<INotificationPreference>(),
);

export const NotificationPreferenceModel = model<INotificationPreference>(
  'NotificationPreference',
  notificationPreferenceSchema,
);
