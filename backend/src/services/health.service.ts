import { checkDatabaseHealth, DatabaseHealth } from '../config/database';
import { env } from '../config/env';

export interface HealthReport {
  service: string;
  status: 'ok' | 'degraded';
  environment: string;
  uptimeSeconds: number;
  database: DatabaseHealth;
}

/**
 * Collects runtime and live MongoDB ping health metrics for the API.
 */
export async function getHealthReport(): Promise<HealthReport> {
  const database = await checkDatabaseHealth();

  return {
    service: 'storva-api',
    status: database.connected && database.pingOk ? 'ok' : 'degraded',
    environment: env.NODE_ENV,
    uptimeSeconds: Math.floor(process.uptime()),
    database,
  };
}
