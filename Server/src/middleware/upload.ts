import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { Request } from 'express';
import { ENV } from '../config/environment.js';
import { cloudinary } from '../config/cloudinary.js';
import { logger } from '../utils/logger.js';

// Ensure uploads folder exists
if (!fs.existsSync(ENV.UPLOADS_DIR)) {
  fs.mkdirSync(ENV.UPLOADS_DIR, { recursive: true });
}

const MIME_TO_EXTENSIONS: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'audio/mpeg': ['.mp3'],
  'audio/webm': ['.webm'],
  'audio/ogg': ['.ogg'],
};

const storage = multer.diskStorage({
  destination: (
    _req: Request,
    _file: Express.Multer.File,
    cb: (error: Error | null, destination: string) => void
  ) => {
    cb(null, ENV.UPLOADS_DIR);
  },
  filename: (
    _req: Request,
    file: Express.Multer.File,
    cb: (error: Error | null, filename: string) => void
  ) => {
    const safeField = file.fieldname.replace(/[^a-zA-Z0-9_-]/g, '') || 'media';
    const rawExt = path.extname(file.originalname).toLowerCase();
    const validExts = MIME_TO_EXTENSIONS[file.mimetype] || [];
    const ext = validExts.includes(rawExt) ? rawExt : validExts[0] || '';
    cb(null, `${safeField}-${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  const validExts = MIME_TO_EXTENSIONS[file.mimetype];
  const ext = path.extname(file.originalname).toLowerCase();

  if (validExts && (!ext || validExts.includes(ext))) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file format. Allowed: JPG, PNG, WEBP, GIF, MP4, WEBM, MP3, OGG.'));
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max
    files: 1,
  },
});

export function cleanupTempFile(file?: Express.Multer.File): void {
  if (!file?.path) return;
  fs.unlink(file.path, () => undefined);
}

/**
 * Uploads file to Cloudinary if configured; otherwise returns local static URL.
 */
export async function processUploadedFile(
  file: Express.Multer.File,
  folder = 'auren'
): Promise<string> {
  if (ENV.CLOUDINARY.IS_CONFIGURED) {
    try {
      const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '');
      const result = await cloudinary.uploader.upload(file.path, {
        folder: `auren/${safeFolder}`,
        resource_type: 'auto',
      });
      cleanupTempFile(file);
      return result.secure_url;
    } catch (error) {
      logger.error('Cloudinary upload failed, falling back to local storage:', error);
      return `/uploads/${file.filename}`;
    }
  }

  return `/uploads/${file.filename}`;
}
