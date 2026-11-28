import { io, Socket } from 'socket.io-client';
import { SOCKET_BASE_URL } from '../config/env';

let socket: Socket | null = null;
const socketListeners = new Set<(s: Socket | null) => void>();

function notifySocketSubscribers(): void {
  socketListeners.forEach((cb) => cb(socket));
}

export function subscribeSocket(callback: (s: Socket | null) => void): () => void {
  socketListeners.add(callback);
  callback(socket);
  return () => {
    socketListeners.delete(callback);
  };
}

export function getSocket(): Socket | null {
  return socket;
}

export function connectSocket(token?: string): Socket {
  const authToken = token || localStorage.getItem('auren_token') || '';

  if (socket) {
    const currentAuth = (socket.auth as { token?: string } | undefined)?.token;
    if (socket.connected && currentAuth === authToken) {
      return socket;
    }
    socket.disconnect();
  }

  socket = io(SOCKET_BASE_URL, {
    auth: { token: authToken },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  socket.on('connect', () => {
    notifySocketSubscribers();
  });

  socket.on('connect_error', (error) => {
    if (import.meta.env.DEV) {
      console.warn('[Socket] Connection error:', error.message);
    }
  });

  notifySocketSubscribers();
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
    notifySocketSubscribers();
  }
}
