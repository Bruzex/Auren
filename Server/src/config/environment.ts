import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '../..');

// Load environment variables from Server/.env when present (Render/host env vars take precedence)
dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function parseAllowedOrigins(): string[] {
  const configured = [process.env.CLIENT_URL, process.env.CORS_ORIGINS]
    .filter(Boolean)
    .flatMap((val) => (val as string).split(','))
    .map(normalizeOrigin)
    .filter(Boolean);

  const devDefaults = IS_PRODUCTION
    ? []
    : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'];

  return Array.from(new Set([...configured, ...devDefaults]));
}

const KNOWN_WEAK_SECRETS = new Set([
  'your_super_secret_jwt_key_here_change_in_production',
  'auren_jwt_default_secret_key_production_2026',
  'secret',
  'changeme',
]);

// Ephemeral dev-only secret if developer hasn't set JWT_SECRET yet
const devFallbackSecret = crypto.randomBytes(32).toString('hex');

export const ENV = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 5000,
  NODE_ENV,
  IS_PRODUCTION,
  CLIENT_URL: normalizeOrigin(process.env.CLIENT_URL || (IS_PRODUCTION ? '' : 'http://localhost:5173')),
  ALLOWED_ORIGINS: parseAllowedOrigins(),
  MONGO_URI: process.env.MONGO_URI || (IS_PRODUCTION ? '' : 'mongodb://localhost:27017/auren'),
  JWT_SECRET: process.env.JWT_SECRET || (IS_PRODUCTION ? '' : devFallbackSecret),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  CLOUDINARY: {
    CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
    API_KEY: process.env.CLOUDINARY_API_KEY || '',
    API_SECRET: process.env.CLOUDINARY_API_SECRET || '',
    IS_CONFIGURED: Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
    ),
  },
  SERVER_ROOT,
  UPLOADS_DIR: path.join(SERVER_ROOT, 'uploads'),
};

export function isOriginAllowed(origin?: string): boolean {
  // Non-browser clients (curl, server health probes, mobile native) omit Origin header
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  return ENV.ALLOWED_ORIGINS.includes(normalized);
}

export function validateEnvironment(): void {
  if (Number.isNaN(ENV.PORT) || ENV.PORT <= 0 || ENV.PORT > 65535) {
    throw new Error(`Invalid PORT configuration: ${process.env.PORT}`);
  }

  if (IS_PRODUCTION) {
    if (!ENV.MONGO_URI) {
      throw new Error('FATAL: MONGO_URI environment variable is required in production.');
    }
    if (!ENV.JWT_SECRET || KNOWN_WEAK_SECRETS.has(ENV.JWT_SECRET) || ENV.JWT_SECRET.length < 32) {
      throw new Error(
        'FATAL: JWT_SECRET must be at least 32 characters and not a placeholder value in production.'
      );
    }
    if (ENV.ALLOWED_ORIGINS.length === 0) {
      console.warn(
        '[WARN] CLIENT_URL / CORS_ORIGINS is empty in production. Browser cross-origin requests will be rejected.'
      );
    }
    if (!ENV.CLOUDINARY.IS_CONFIGURED) {
      console.warn(
        '[WARN] Cloudinary credentials not set in production. Uploaded media on local disk may be lost across Render redeploys.'
      );
    }
  } else if (!process.env.JWT_SECRET) {
    console.warn('[WARN] JWT_SECRET not set in Server/.env; using ephemeral per-process dev secret.');
  }
}
