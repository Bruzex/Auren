import { api, getMediaUrl } from './api';
import type { User } from '../types/social';

export interface BackendUserPayload {
  id?: string;
  _id?: string;
  fullName?: string;
  name?: string;
  username?: string;
  avatar?: string;
  bio?: string;
  isOnline?: boolean;
  online?: boolean;
  isPrivate?: boolean;
  lastSeen?: string | Date;
  mutuals?: number;
  isMutual?: boolean;
}

export interface AuthStats {
  followersCount: number;
  followingCount: number;
  storiesCount: number;
  unreadNotificationsCount: number;
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  data: {
    token: string;
    user: BackendUserPayload;
  };
}

export interface MeResponse {
  success: boolean;
  data: {
    user: BackendUserPayload;
    stats: AuthStats;
  };
}

export function formatBackendUser(raw: BackendUserPayload): User {
  let formattedLastSeen: string | undefined;
  if (raw.lastSeen) {
    try {
      const parsed = new Date(raw.lastSeen);
      formattedLastSeen = Number.isNaN(parsed.getTime())
        ? String(raw.lastSeen)
        : parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      formattedLastSeen = undefined;
    }
  }

  return {
    id: raw.id || raw._id || '',
    name: raw.fullName || raw.name || 'User',
    username: raw.username || 'user',
    avatar: getMediaUrl(raw.avatar),
    bio: raw.bio || '',
    online: Boolean(raw.isOnline ?? raw.online),
    isPrivate: Boolean(raw.isPrivate),
    lastSeen: formattedLastSeen,
    mutuals: raw.mutuals ?? 0,
    isMutual: raw.isMutual,
  };
}

export const authService = {
  async register(data: {
    username: string;
    email: string;
    password: string;
    fullName: string;
    bio?: string;
  }): Promise<{ token: string; user: User }> {
    const res = await api.post<AuthResponse>('/auth/register', data);
    const { token, user } = res.data.data;
    const formatted = formatBackendUser(user);
    localStorage.setItem('auren_token', token);
    localStorage.setItem('auren_user', JSON.stringify(formatted));
    return { token, user: formatted };
  },

  async login(usernameOrEmail: string, password: string): Promise<{ token: string; user: User }> {
    const res = await api.post<AuthResponse>('/auth/login', { usernameOrEmail, password });
    const { token, user } = res.data.data;
    const formatted = formatBackendUser(user);
    localStorage.setItem('auren_token', token);
    localStorage.setItem('auren_user', JSON.stringify(formatted));
    return { token, user: formatted };
  },

  async getMe(): Promise<{ user: User; stats: AuthStats }> {
    const res = await api.get<MeResponse>('/auth/me');
    const { user, stats } = res.data.data;
    const formatted = formatBackendUser(user);
    localStorage.setItem('auren_user', JSON.stringify(formatted));
    return { user: formatted, stats };
  },

  async updateProfile(data: {
    fullName?: string;
    username?: string;
    bio?: string;
    isPrivate?: boolean;
    avatar?: string;
  }): Promise<User> {
    const res = await api.put<{ success: boolean; data: { user: BackendUserPayload } }>(
      '/auth/profile',
      data
    );
    const formatted = formatBackendUser(res.data.data.user);
    localStorage.setItem('auren_user', JSON.stringify(formatted));
    return formatted;
  },

  async uploadAvatar(file: File): Promise<string> {
    const formData = new FormData();
    formData.append('avatar', file);
    const res = await api.post<{
      success: boolean;
      data: { avatar: string; user: BackendUserPayload };
    }>('/auth/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    const formatted = formatBackendUser(res.data.data.user);
    localStorage.setItem('auren_user', JSON.stringify(formatted));
    return getMediaUrl(res.data.data.avatar);
  },

  async logoutRemote(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } catch {
      // Ignore network/401 failures when clearing client session
    }
  },

  logout(): void {
    localStorage.removeItem('auren_token');
    localStorage.removeItem('auren_user');
  },

  getSavedUser(): User | null {
    const saved = localStorage.getItem('auren_user');
    if (!saved) return null;
    try {
      return JSON.parse(saved) as User;
    } catch {
      return null;
    }
  },

  getToken(): string | null {
    return localStorage.getItem('auren_token');
  },
};
