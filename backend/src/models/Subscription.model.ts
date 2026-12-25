import { Document, model, Schema, Types } from 'mongoose';
import { createBaseSchemaOptions } from './BaseSchemaOptions';

export type PlanId = 'free' | 'growth' | 'pro' | 'enterprise';
export type BillingInterval = 'monthly' | 'yearly';
export type SubscriptionStatus =
  | 'free'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired';

export interface ISubscription extends Document {
  ownerId: Types.ObjectId;
  planId: PlanId;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  trialEndsAt?: Date | null;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  pendingPlanId?: PlanId | null;
  pendingInterval?: BillingInterval | null;
  /** Downgrade waiting for the next renewal. Separate from the open checkout above. */
  scheduledPlanId?: PlanId | null;
  scheduledInterval?: BillingInterval | null;
  cancelAtPeriodEnd: boolean;
  reminder7SentFor?: Date | null;
  reminder1SentFor?: Date | null;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  lastPaymentAmount?: number | null;
  lastPaymentError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    planId: {
      type: String,
      enum: ['free', 'growth', 'pro', 'enterprise'],
      default: 'free',
      required: true,
    },
    billingInterval: {
      type: String,
      enum: ['monthly', 'yearly'],
      default: 'monthly',
      required: true,
    },
    status: {
      type: String,
      enum: ['free', 'trialing', 'active', 'past_due', 'cancelled', 'expired'],
      default: 'free',
      required: true,
    },
    trialEndsAt: {
      type: Date,
      default: null,
    },
    currentPeriodStart: {
      type: Date,
      default: null,
    },
    currentPeriodEnd: {
      type: Date,
      default: null,
    },
    pendingPlanId: {
      type: String,
      enum: ['free', 'growth', 'pro', 'enterprise', null],
      default: null,
    },
    pendingInterval: {
      type: String,
      enum: ['monthly', 'yearly', null],
      default: null,
    },
    scheduledPlanId: {
      type: String,
      enum: ['growth', 'pro', 'enterprise', null],
      default: null,
    },
    scheduledInterval: {
      type: String,
      enum: ['monthly', 'yearly', null],
      default: null,
    },
    reminder7SentFor: { type: Date, default: null },
    reminder1SentFor: { type: Date, default: null },
    cancelAtPeriodEnd: {
      type: Boolean,
      default: false,
    },
    gatewayOrderId: {
      type: String,
      default: null,
      trim: true,
    },
    gatewayPaymentId: {
      type: String,
      default: null,
      trim: true,
    },
    lastPaymentAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    lastPaymentError: {
      type: String,
      default: null,
      maxlength: 300,
    },
  },
  createBaseSchemaOptions<ISubscription>(),
);

export const SubscriptionModel = model<ISubscription>('Subscription', subscriptionSchema);
