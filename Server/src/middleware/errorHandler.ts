import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger.js';
import { ENV } from '../config/environment.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    message: `Cannot ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  logger.error('Application Error:', err?.message || err);

  let statusCode = err?.statusCode || 500;
  let message = err?.message || 'Internal Server Error';

  if (message === 'Not allowed by CORS') {
    statusCode = 403;
  }

  // Malformed JSON request body
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    statusCode = 400;
    message = 'Invalid JSON payload in request body.';
  }

  // Mongoose duplicate key error (code 11000)
  if (err?.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    message = `An account or record with this ${field} already exists.`;
  }

  // Mongoose validation error
  if (err?.name === 'ValidationError') {
    statusCode = 400;
    const errors = Object.values(err.errors || {}).map((e: any) => e.message);
    message = errors.join(', ') || 'Validation error';
  }

  // Mongoose CastError (invalid ObjectId)
  if (err?.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource identifier format.';
  }

  // JWT errors
  if (err?.name === 'JsonWebTokenError') {
    statusCode = 401;
    message = 'Invalid authentication token';
  }
  if (err?.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Authentication token has expired';
  }

  // Multer errors & file upload validation errors
  if (err?.name === 'MulterError') {
    statusCode = 400;
    if (err.code === 'LIMIT_FILE_SIZE') {
      statusCode = 413;
      message = 'Uploaded file is too large (maximum size is 25MB).';
    }
  } else if (typeof message === 'string' && message.startsWith('Invalid file format.')) {
    statusCode = 400;
  }

  // Never leak raw internal server errors in production
  if (statusCode >= 500 && ENV.IS_PRODUCTION) {
    message = 'Internal server error. Please try again later.';
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(ENV.NODE_ENV === 'development' && err?.stack ? { stack: err.stack } : {}),
  });
}
