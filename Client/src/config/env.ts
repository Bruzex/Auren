const LOCAL_DEV_SERVER_URL = 'http://localhost:5000';

function normalizeServerOrigin(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '').replace(/\/api$/i, '');
}

const configuredServerOrigin = normalizeServerOrigin(import.meta.env.VITE_API_URL);
const configuredSocketOrigin = normalizeServerOrigin(import.meta.env.VITE_SOCKET_URL);

export const SERVER_BASE_URL =
  configuredServerOrigin || (import.meta.env.DEV ? LOCAL_DEV_SERVER_URL : '');

export const API_BASE_URL = SERVER_BASE_URL ? `${SERVER_BASE_URL}/api` : '/api';

export const SOCKET_BASE_URL = configuredSocketOrigin || SERVER_BASE_URL;

export const ENV_CONFIG_MISSING = !import.meta.env.DEV && !configuredServerOrigin;

if (ENV_CONFIG_MISSING) {
  console.error(
    '[Auren Config] VITE_API_URL is not configured for this production build. ' +
      'Set VITE_API_URL in your Vercel environment variables (e.g. https://your-backend.onrender.com).'
  );
}
