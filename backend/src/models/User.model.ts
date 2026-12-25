import { Document, model, Schema, Types } from 'mongoose';
import { createBaseSchemaOptions } from './BaseSchemaOptions';

export type UserRole = 'super_admin' | 'store_owner' | 'customer';
export type UserStatus = 'active' | 'disabled';
export type AuthProvider = 'local' | 'google';

export interface IUser extends Document {
  tenantId?: Types.ObjectId | null;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  authProvider: AuthProvider;
  googleId?: string | null;
  passwordHash?: string | null;
  failedLoginAttempts: number;
  lockUntil?: Date | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchemaOptions = createBaseSchemaOptions<IUser>();

const userSchema = new Schema<IUser>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    role: {
      type: String,
      enum: ['super_admin', 'store_owner', 'customer'],
      default: 'store_owner',
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'disabled'],
      default: 'active',
    },
    authProvider: {
      type: String,
      enum: ['local', 'google'],
      default: 'local',
    },
    googleId: {
      type: String,
      default: null,
      sparse: true,
      index: true,
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    ...userSchemaOptions,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret) => {
        const obj = ret as unknown as Record<string, unknown>;
        obj['id'] = String(obj['_id']);
        delete obj['_id'];
        delete obj['passwordHash'];
        delete obj['failedLoginAttempts'];
        delete obj['lockUntil'];
        return obj;
      },
    },
  },
);

userSchema.index({ email: 1, tenantId: 1 }, { unique: true });

export const UserModel = model<IUser>('User', userSchema);
