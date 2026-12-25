import mongoose from 'mongoose';
import { env } from './env';

const READY_STATE_LABELS: Record<number, string> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export interface DatabaseHealth {
  engine: 'mongodb';
  odm: 'mongoose';
  state: string;
  readyState: number;
  connected: boolean;
  pingOk: boolean;
  latencyMs: number | null;
}

let listenersRegistered = false;

/**
 * Connects Mongoose to MongoDB with production-safe pooling and timeout defaults.
 */
export async function connectDatabase(): Promise<void> {
  mongoose.set('strictQuery', true);
  // Do not enable Mongoose sanitizeFilter globally: it rewrites our own $gte/$in/$exists filters.
  // User input is stripped of operator keys by sanitizeInputs in app.ts.
  mongoose.set('sanitizeFilter', false);

  if (!listenersRegistered) {
    listenersRegistered = true;

    mongoose.connection.on('connected', () => {
      console.info('[STORVA DB] MongoDB connected');
    });

    mongoose.connection.on('error', (error) => {
      const safeMsg = error.message.replace(
        /(mongodb(?:\+srv)?:\/\/)([^@/]+@)/gi,
        '$1***:***@',
      );
      console.error('[STORVA DB] MongoDB connection error:', safeMsg);
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('[STORVA DB] MongoDB disconnected');
    });
  }

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 10,
    minPoolSize: 1,
    autoIndex: env.NODE_ENV !== 'production',
  });
}

/**
 * Gracefully closes the Mongoose connection.
 */
export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.info('[STORVA DB] MongoDB connection closed');
  }
}

/**
 * Returns the current Mongoose connection state and executes a live admin ping when connected.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const readyState = mongoose.connection.readyState;
  const state = READY_STATE_LABELS[readyState] ?? 'unknown';
  const connected = readyState === 1;

  if (!connected || !mongoose.connection.db) {
    return {
      engine: 'mongodb',
      odm: 'mongoose',
      state,
      readyState,
      connected: false,
      pingOk: false,
      latencyMs: null,
    };
  }

  const start = performance.now();
  try {
    await mongoose.connection.db.admin().ping();
    return {
      engine: 'mongodb',
      odm: 'mongoose',
      state,
      readyState,
      connected: true,
      pingOk: true,
      latencyMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch {
    return {
      engine: 'mongodb',
      odm: 'mongoose',
      state,
      readyState,
      connected: false,
      pingOk: false,
      latencyMs: null,
    };
  }
}
