import { Document, model, Schema, Types } from 'mongoose';
import { createBaseSchemaOptions, TenantScopedDocument, tenantScopedPlugin } from './BaseSchemaOptions';

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export interface IReview extends Document, TenantScopedDocument {
  productId: Types.ObjectId;
  orderId: Types.ObjectId;
  rating: number;
  text: string;
  authorName: string;
  status: ReviewStatus;
  createdAt: Date;
}

const schema = new Schema<IReview>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    authorName: { type: String, required: true, trim: true, maxlength: 60 },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  },
  createBaseSchemaOptions<IReview>(),
);

schema.plugin(tenantScopedPlugin);
// One review per product per order.
schema.index({ tenantId: 1, orderId: 1, productId: 1 }, { unique: true });
schema.index({ tenantId: 1, productId: 1, status: 1, createdAt: -1 });

export const ReviewModel = model<IReview>('Review', schema);
