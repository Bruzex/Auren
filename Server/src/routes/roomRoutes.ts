import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createRoom,
  joinRoom,
  getRoomDetails,
  getRecentRooms,
  createRoomSchema,
  joinRoomSchema,
} from '../controllers/roomController.js';
import { optionalAuthenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ENV } from '../config/environment.js';

const router = Router();

const roomLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: ENV.IS_PRODUCTION ? 60 : 300,
  message: {
    success: false,
    message: 'Too many room requests. Please wait a moment and try again.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/', roomLimiter, optionalAuthenticate, validate(createRoomSchema), createRoom);
router.post('/join', roomLimiter, optionalAuthenticate, validate(joinRoomSchema), joinRoom);
router.get('/', optionalAuthenticate, getRecentRooms);
router.get('/:code', roomLimiter, optionalAuthenticate, getRoomDetails);

export default router;
