import { Request, Response, NextFunction } from 'express';
import { verifyToken, TokenPayload } from '../utils/jwt.js';
import { User, IUser } from '../models/User.js';
import { isValidObjectId } from '../utils/security.js';

export interface AuthRequest extends Request {
  user?: IUser;
  tokenPayload?: TokenPayload;
  file?: Express.Multer.File;
}

function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    return bearer || undefined;
  }
  if (typeof req.cookies?.token === 'string' && req.cookies.token.trim()) {
    return req.cookies.token.trim();
  }
  return undefined;
}

export async function authenticate(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);

    if (!token) {
      res.status(401).json({
        success: false,
        message: 'Authentication required. No token provided.',
      });
      return;
    }

    const payload = verifyToken(token);
    if (!isValidObjectId(payload.userId)) {
      res.status(401).json({
        success: false,
        message: 'Invalid authentication token.',
      });
      return;
    }

    const user = await User.findById(payload.userId);
    if (!user) {
      res.status(401).json({
        success: false,
        message: 'Invalid token. User no longer exists.',
      });
      return;
    }

    req.user = user;
    req.tokenPayload = payload;
    next();
  } catch {
    res.status(401).json({
      success: false,
      message: 'Invalid or expired token.',
    });
  }
}

export async function optionalAuthenticate(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);

    if (token) {
      const payload = verifyToken(token);
      if (isValidObjectId(payload.userId)) {
        const user = await User.findById(payload.userId);
        if (user) {
          req.user = user;
          req.tokenPayload = payload;
        }
      }
    }
  } catch {
    // Ignore invalid/expired tokens for optional authentication
  }
  next();
}
