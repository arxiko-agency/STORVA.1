import { model, Schema, Types } from 'mongoose';

/** One-time code that carries a Google sign-in from storva.online to a store subdomain. */
export interface IAuthHandoff {
  codeHash: string;
  codeChallenge: string;
  storeSlug: string;
  userId: Types.ObjectId;
  expiresAt: Date;
}

const authHandoffSchema = new Schema<IAuthHandoff>({
  codeHash: { type: String, required: true, unique: true },
  codeChallenge: { type: String, required: true },
  storeSlug: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
});

export const AuthHandoffModel = model<IAuthHandoff>('AuthHandoff', authHandoffSchema);
