import axios, { AxiosError } from 'axios';
import { API_BASE_URL, SERVER_BASE_URL } from '../config/env';

export { API_BASE_URL, SERVER_BASE_URL };

export const UNAUTHORIZED_EVENT = 'auren:unauthorized';

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
  // 60s timeout accommodates Render free-tier cold starts (typically 30-50s after 15m idle)
  timeout: 60000,
});

// Fire-and-forget health ping to wake up sleeping Render free-tier instances early
let warmupPromise: Promise<void> | null = null;
export function warmUpServer(): Promise<void> {
  if (!warmupPromise) {
    warmupPromise = api
      .get('/health', { timeout: 60000 })
      .then(() => undefined)
      .catch(() => {
        warmupPromise = null;
      });
  }
  return warmupPromise;
}

// Request interceptor: attach token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('auren_token');
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: handle 401s cleanly and notify AuthContext
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: string }>) => {
    if (error.response?.status === 401) {
      const requestUrl = error.config?.url || '';
      const isAuthCredentialAttempt =
        requestUrl.includes('/auth/login') || requestUrl.includes('/auth/register');

      if (!isAuthCredentialAttempt) {
        localStorage.removeItem('auren_token');
        localStorage.removeItem('auren_user');
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      }
    }
    return Promise.reject(error);
  }
);

export function getApiErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string; errors?: Array<{ message: string }> } | undefined;
    if (data?.errors?.length) {
      return data.errors[0].message || data.message || fallback;
    }
    if (data?.message) return data.message;
    if (err.code === 'ECONNABORTED') {
      return 'Server is taking longer than expected to wake up. Please try again.';
    }
    if (!err.response) return 'Cannot reach the server right now. Check your connection.';
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/**
 * Resolves a media URL against the configured backend origin when served from /uploads.
 */
export function getMediaUrl(path?: string): string {
  if (!path) return '';
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:') ||
    path.startsWith('blob:')
  ) {
    return path;
  }
  if (path.startsWith('/uploads')) {
    return `${SERVER_BASE_URL}${path}`;
  }
  return path;
}
