import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { ENV, isOriginAllowed } from './config/environment.js';
import apiRoutes from './routes/index.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { sanitizeRequestMiddleware } from './utils/security.js';

export function createApp(): Application {
  const app: Application = express();

  // Required behind Render / reverse proxies so rate-limit & client IPs are accurate
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers with crossOriginResourcePolicy configured for uploaded media
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // Strict origin-checked CORS
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    })
  );

  // Request logging
  app.use(morgan(ENV.IS_PRODUCTION ? 'combined' : 'dev'));

  // Body & cookie parsers
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Prevent NoSQL $ operator / prototype pollution keys in body & query
  app.use(sanitizeRequestMiddleware);

  // Global API rate limiter (excludes Render/uptime health check endpoint)
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: ENV.IS_PRODUCTION ? 300 : 1000,
    skip: (req) => req.path === '/health' || req.path.startsWith('/health/'),
    message: {
      success: false,
      message: 'Too many requests. Please slow down and try again shortly.',
    },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  // Serve static uploaded media
  app.use('/uploads', express.static(ENV.UPLOADS_DIR, { maxAge: '7d' }));

  // Mount API routes
  app.use('/api', apiRoutes);

  // Root info endpoint
  app.get('/', (_req: Request, res: Response) => {
    res.json({
      name: 'Auren Social Backend API',
      version: '1.0.0',
      status: 'active',
      health: '/api/health',
    });
  });

  // 404 & Central Error Handler
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
