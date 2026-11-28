import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { authService, type AuthStats } from '../services/auth';
import { UNAUTHORIZED_EVENT } from '../services/api';
import { connectSocket, disconnectSocket, subscribeSocket } from '../services/socket';
import { cacheUser } from '../utils/users';
import type { User } from '../types/social';

interface AuthContextType {
  user: User | null;
  stats: AuthStats | null;
  token: string | null;
  isLoading: boolean;
  login: (usernameOrEmail: string, password: string) => Promise<void>;
  register: (data: {
    username: string;
    email: string;
    password: string;
    fullName: string;
    bio?: string;
  }) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  markNotificationsReadLocally: () => void;
  updateProfile: (data: {
    fullName?: string;
    username?: string;
    bio?: string;
    isPrivate?: boolean;
  }) => Promise<User>;
  uploadAvatar: (file: File) => Promise<string>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => authService.getSavedUser());
  const [stats, setStats] = useState<AuthStats | null>(null);
  const [token, setToken] = useState<string | null>(() => authService.getToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const clearSessionState = useCallback(() => {
    authService.logout();
    disconnectSocket();
    setUser(null);
    setStats(null);
    setToken(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await authService.getMe();
      setUser(data.user);
      setStats(data.stats);
      cacheUser(data.user);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('Failed to refresh user profile:', err);
      }
    }
  }, []);

  const markNotificationsReadLocally = useCallback(() => {
    setStats((prev) => (prev ? { ...prev, unreadNotificationsCount: 0 } : prev));
  }, []);

  // Listen for global 401 unauthorized events from Axios interceptor
  useEffect(() => {
    const onUnauthorized = () => {
      clearSessionState();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, [clearSessionState]);

  // Initialize auth state on mount
  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      const storedToken = authService.getToken();
      if (!storedToken) {
        if (mounted) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      try {
        const data = await authService.getMe();
        if (mounted) {
          setUser(data.user);
          setStats(data.stats);
          cacheUser(data.user);
          connectSocket(storedToken);
        }
      } catch {
        authService.logout();
        disconnectSocket();
        if (mounted) {
          setUser(null);
          setStats(null);
          setToken(null);
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    initAuth();

    return () => {
      mounted = false;
    };
  }, []);

  // Socket notification listener using subscriber so it attaches reliably on connect/reconnect
  useEffect(() => {
    if (!token) return;
    connectSocket(token);

    let activeSocket: ReturnType<typeof connectSocket> | null = null;
    const onNotification = () => {
      setStats((prev) =>
        prev
          ? { ...prev, unreadNotificationsCount: prev.unreadNotificationsCount + 1 }
          : null
      );
    };

    const unsubscribe = subscribeSocket((s) => {
      if (activeSocket && activeSocket !== s) {
        activeSocket.off('new_notification', onNotification);
      }
      activeSocket = s;
      if (s) {
        s.off('new_notification', onNotification);
        s.on('new_notification', onNotification);
      }
    });

    return () => {
      unsubscribe();
      if (activeSocket) {
        activeSocket.off('new_notification', onNotification);
      }
    };
  }, [token]);

  const login = async (usernameOrEmail: string, password: string) => {
    const data = await authService.login(usernameOrEmail, password);
    setToken(data.token);
    setUser(data.user);
    cacheUser(data.user);
    connectSocket(data.token);
    await refreshUser();
  };

  const register = async (userData: {
    username: string;
    email: string;
    password: string;
    fullName: string;
    bio?: string;
  }) => {
    const data = await authService.register(userData);
    setToken(data.token);
    setUser(data.user);
    cacheUser(data.user);
    connectSocket(data.token);
    await refreshUser();
  };

  const logout = () => {
    void authService.logoutRemote();
    clearSessionState();
  };

  const updateProfile = async (data: {
    fullName?: string;
    username?: string;
    bio?: string;
    isPrivate?: boolean;
  }) => {
    const updated = await authService.updateProfile(data);
    setUser(updated);
    cacheUser(updated);
    return updated;
  };

  const uploadAvatar = async (file: File) => {
    const avatarUrl = await authService.uploadAvatar(file);
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, avatar: avatarUrl };
      cacheUser(next);
      return next;
    });
    return avatarUrl;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        stats,
        token,
        isLoading,
        login,
        register,
        logout,
        refreshUser,
        markNotificationsReadLocally,
        updateProfile,
        uploadAvatar,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
