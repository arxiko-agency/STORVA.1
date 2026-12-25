import http from 'http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { sendDueCartReminders } from './services/cartReminder.service';
import { sendPlanExpiryReminders } from './services/subscriptionReminder.service';
import { expireUnpaidOrders } from './services/orderExpiry.service';

async function bootstrap(): Promise<void> {
  try {
    await connectDatabase();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (env.NODE_ENV === 'production') {
      console.error('[STORVA API] Fatal: Could not connect to MongoDB:', message);
      process.exit(1);
    }
    console.warn(
      `[STORVA API] Warning: MongoDB not reachable (${message}). Starting API in degraded mode.`,
    );
  }

  const app = createApp();
  const server = http.createServer(app);

  server.listen(env.PORT, () => {
    console.info(`[STORVA API] Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  // Return stock held by online orders that were never paid.
  setInterval(
    () => {
      expireUnpaidOrders().catch((error: unknown) =>
        console.error('[STORVA API] Unpaid order cleanup failed:', error),
      );
    },
    5 * 60 * 1000,
  ).unref();

  setInterval(
    () => {
      sendDueCartReminders().catch((error: unknown) =>
        console.error('[STORVA API] Cart reminder run failed:', error),
      );
    },
    5 * 60 * 1000,
  ).unref();

  // Plan expiry emails (7 days and 1 day before).
  const runPlanReminders = () =>
    sendPlanExpiryReminders().catch((error: unknown) =>
      console.error('[STORVA API] Plan expiry reminder run failed:', error),
    );
  void runPlanReminders();
  setInterval(runPlanReminders, 60 * 60 * 1000).unref();

  const shutdown = async (signal: string): Promise<void> => {
    console.info(`[STORVA API] Received ${signal}, shutting down gracefully...`);
    const forceExitTimer = setTimeout(() => {
      console.error('[STORVA API] Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    server.close(async () => {
      clearTimeout(forceExitTimer);
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
