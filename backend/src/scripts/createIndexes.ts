import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import '../models';

/** Creates any missing indexes. Never drops indexes or data. */
async function main(): Promise<void> {
  await connectDatabase();
  for (const model of Object.values(mongoose.models)) {
    await model.createIndexes();
    console.info(`[STORVA DB] Indexes ready: ${model.modelName}`);
  }
  await disconnectDatabase();
}

main().catch((error: unknown) => {
  console.error('[STORVA DB] Index creation failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
