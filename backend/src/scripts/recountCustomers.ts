import { connectDatabase, disconnectDatabase } from '../config/database';
import { CustomerModel } from '../models';
import { refreshCustomerStats } from '../services/orderEffects.service';

/** One-off: corrects totals saved before cancelled orders were excluded. Safe to re-run. */
async function main(): Promise<void> {
  await connectDatabase();
  let n = 0;
  for await (const c of CustomerModel.find({}).select('tenantId email').cursor()) {
    await refreshCustomerStats(c.tenantId, c.email);
    n += 1;
  }
  console.info(`[STORVA] Recounted ${n} customers`);
  await disconnectDatabase();
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
