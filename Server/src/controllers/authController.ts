import { Response, NextFunction, CookieOptions } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { generateToken } from '../utils/jwt.js';
import { AuthRequest } from '../middleware/auth.js';
import { cleanupTempFile, processUploadedFile } from '../middleware/upload.js';
import { Notification } from '../models/Notification.js';
import { Story } from '../models/Story.js';
import { ENV } from '../config/environment.js';
import { isSafeMediaUrl } from '../utils/security.js';

export const registerSchema = z.object({
  body: z.object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(30, 'Username cannot exceed 30 characters')
      .regex(
        /^[a-zA-Z0-9._]+$/,
        'Username can only contain letters, numbers, dots, and underscores'
      ),
    email: z.string().trim().email('Please provide a valid email'),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(128, 'Password cannot exceed 128 characters'),
    fullName: z.string().trim().min(1, 'Full name is required').max(60),
    bio: z.string().trim().max(200).optional(),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    usernameOrEmail: z.string().trim().min(1, 'Username or email is required'),
    password: z.string().min(1, 'Password is required'),
  }),
});

export const updateProfileSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(1, 'Full name cannot be empty').max(60).optional(),
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(30, 'Username cannot exceed 30 characters')
      .regex(
        /^[a-zA-Z0-9._]+$/,
        'Username can only contain letters, numbers, dots, and underscores'
      )
      .optional(),
    bio: z.string().trim().max(200).optional(),
    isPrivate: z.boolean().optional(),
    avatar: z
      .string()
      .trim()
      .refine((val) => val === '' || isSafeMediaUrl(val), 'Invalid avatar URL')
      .optional(),
  }),
});

function getAuthCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: ENV.IS_PRODUCTION,
    sameSite: ENV.IS_PRODUCTION ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

export async function register(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { username, email, password, fullName, bio } = req.body;
    const normalizedUsername = username.toLowerCase();
    const normalizedEmail = email.toLowerCase();

    const existingUser = await User.findOne({
      $or: [{ username: normalizedUsername }, { email: normalizedEmail }],
    });

    if (existingUser) {
      const field = existingUser.username === normalizedUsername ? 'Username' : 'Email';
      res.status(409).json({
        success: false,
        message: `${field} is already in use.`,
      });
      return;
    }

    const user = await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      password,
      fullName,
      bio: bio || '',
      isOnline: true,
      lastSeen: new Date(),
    });

    const token = generateToken({
      userId: user.id,
      username: user.username,
    });

    res.cookie('token', token, getAuthCookieOptions());

    res.status(201).json({
      success: true,
      message: 'Account created successfully',
      data: {
        token,
        user,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function login(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { usernameOrEmail, password } = req.body;
    const query = usernameOrEmail.toLowerCase();

    const user = await User.findOne({
      $or: [{ username: query }, { email: query }],
    }).select('+password');

    if (!user || !(await user.comparePassword(password))) {
      // Uniform message prevents username/email enumeration
      res.status(401).json({
        success: false,
        message: 'Invalid username/email or password.',
      });
      return;
    }

    user.isOnline = true;
    user.lastSeen = new Date();
    await user.save();

    const token = generateToken({
      userId: user.id,
      username: user.username,
    });

    res.cookie('token', token, getAuthCookieOptions());

    res.status(200).json({
      success: true,
      message: 'Logged in successfully',
      data: {
        token,
        user: user.toJSON(),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function logout(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (req.user) {
      await User.findByIdAndUpdate(req.user._id, {
        $set: { isOnline: false, lastSeen: new Date() },
      });
    }

    const { maxAge: _maxAge, ...clearOpts } = getAuthCookieOptions();
    res.clearCookie('token', clearOpts);

    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
}

export async function getMe(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const [unreadNotificationsCount, activeStoriesCount] = await Promise.all([
      Notification.countDocuments({ recipient: user._id, read: false }),
      Story.countDocuments({ user: user._id, expiresAt: { $gt: new Date() } }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        user: user.toJSON(),
        stats: {
          followersCount: user.followers.length,
          followingCount: user.following.length,
          storiesCount: activeStoriesCount,
          unreadNotificationsCount,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function updateProfile(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = req.user!;
    const { fullName, username, bio, isPrivate, avatar } = req.body;

    if (username !== undefined) {
      const normalized = username.toLowerCase();
      if (normalized !== user.username) {
        const taken = await User.exists({
          username: normalized,
          _id: { $ne: user._id },
        });
        if (taken) {
          res.status(409).json({
            success: false,
            message: 'Username is already taken.',
          });
          return;
        }
        user.username = normalized;
      }
    }

    if (fullName !== undefined) user.fullName = fullName;
    if (bio !== undefined) user.bio = bio;
    if (isPrivate !== undefined) user.isPrivate = isPrivate;
    if (avatar !== undefined) user.avatar = avatar;

    await user.save();

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        user: user.toJSON(),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function uploadAvatar(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      res.status(400).json({
        success: false,
        message: 'No avatar image file provided',
      });
      return;
    }

    if (!req.file.mimetype.startsWith('image/')) {
      cleanupTempFile(req.file);
      res.status(400).json({
        success: false,
        message: 'Avatar must be an image file (JPG, PNG, WEBP, or GIF).',
      });
      return;
    }

    const avatarUrl = await processUploadedFile(req.file, 'avatars');
    const user = req.user!;
    user.avatar = avatarUrl;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'Avatar updated successfully',
      data: {
        avatar: avatarUrl,
        user: user.toJSON(),
      },
    });
  } catch (error) {
    cleanupTempFile(req.file);
    next(error);
  }
}
