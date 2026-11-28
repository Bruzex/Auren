import http from 'http';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { initSocketServer } from './sockets/index.js';
import { ENV, validateEnvironment } from './config/environment.js';
import { logger } from './utils/logger.js';

let serverRef: http.Server | null = null;
let ioRef: ReturnType<typeof initSocketServer> | null = null;
let isShuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 10s, forcing exit.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    if (ioRef) {
      await new Promise<void>((resolve) => ioRef!.close(() => resolve()));
      logger.info('Socket.io server closed.');
    }
    if (serverRef) {
      await new Promise<void>((resolve) => serverRef!.close(() => resolve()));
      logger.info('HTTP server closed.');
    }
    await disconnectDB();
    process.exit(exitCode);
  } catch (err) {
    logger.error('Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  void shutdown('uncaughtException', 1);
});

async function bootstrap(): Promise<void> {
  validateEnvironment();
  await connectDB();

  const app = createApp();
  const httpServer = http.createServer(app);
  serverRef = httpServer;

  ioRef = initSocketServer(httpServer);

  httpServer.listen(ENV.PORT, () => {
    logger.info(`✨ Auren API Server listening on port ${ENV.PORT}`);
    logger.info(`📡 Environment: ${ENV.NODE_ENV}`);
    logger.info(`🌐 Allowed Origins: ${ENV.ALLOWED_ORIGINS.join(', ') || '(none configured)'}`);
  });

  process.on('SIGTERM', () => void shutdown('SIGTERM', 0));
  process.on('SIGINT', () => void shutdown('SIGINT', 0));
}

bootstrap().catch((err) => {
  logger.error('Fatal bootstrap error:', err);
  process.exit(1);
});
