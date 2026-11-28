import { Socket } from 'socket.io';
import { verifyToken, TokenPayload } from '../utils/jwt.js';
import { User, IUser } from '../models/User.js';
import { logger } from '../utils/logger.js';
import { isValidObjectId } from '../utils/security.js';

export interface AuthenticatedSocket extends Socket {
  user?: IUser;
  tokenPayload?: TokenPayload;
}

function parseCookieToken(cookieHeader?: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rawVal] = part.trim().split('=');
    if (rawKey === 'token') {
      return decodeURIComponent(rawVal.join('='));
    }
  }
  return undefined;
}

export async function socketAuthMiddleware(
  socket: AuthenticatedSocket,
  next: (err?: Error) => void
): Promise<void> {
  try {
    const authHeader = socket.handshake.headers?.authorization;
    const bearer =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

    const token =
      (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token.trim()) ||
      bearer ||
      parseCookieToken(socket.handshake.headers?.cookie);

    if (!token) {
      // Guest connection permitted strictly for public anonymous rooms
      return next();
    }

    const payload = verifyToken(token);
    if (!isValidObjectId(payload.userId)) {
      return next();
    }

    const user = await User.findById(payload.userId);
    if (user) {
      socket.user = user;
      socket.tokenPayload = payload;
    }

    next();
  } catch (err: any) {
    logger.debug('Socket auth skipped (proceeding as guest):', err?.message || 'invalid token');
    next();
  }
}
