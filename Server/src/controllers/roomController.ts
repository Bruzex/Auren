import { Response, NextFunction } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { AnonymousRoom } from '../models/AnonymousRoom.js';
import { generateRoomCode, getRandomAlias } from '../utils/roomCode.js';
import { AuthRequest } from '../middleware/auth.js';

const MAX_ROOM_PARTICIPANTS = 12;

export const createRoomSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(50).optional().default('Secret Room'),
    duration: z.enum(['1h', '24h', '7d']).optional().default('24h'),
  }),
});

export const joinRoomSchema = z.object({
  body: z.object({
    code: z
      .string()
      .trim()
      .min(5, 'Room code must be at least 5 characters')
      .max(12, 'Invalid room code')
      .regex(/^[a-zA-Z0-9-]+$/, 'Invalid room code characters'),
    alias: z.string().trim().min(1).max(30).optional(),
  }),
});

export async function createRoom(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { name, duration } = req.body;

    let durationMs = 24 * 60 * 60 * 1000;
    if (duration === '1h') durationMs = 60 * 60 * 1000;
    if (duration === '7d') durationMs = 7 * 24 * 60 * 60 * 1000;

    const expiresAt = new Date(Date.now() + durationMs);

    let code = generateRoomCode(6);
    let attempts = 0;
    while ((await AnonymousRoom.exists({ code })) && attempts < 10) {
      code = generateRoomCode(6);
      attempts++;
    }

    const room = await AnonymousRoom.create({
      code,
      name,
      creator: req.user?._id,
      duration,
      expiresAt,
      isActive: true,
      participants: [],
      messages: [],
    });

    res.status(201).json({
      success: true,
      message: 'Anonymous room created',
      data: {
        code: room.code,
        name: room.name,
        duration: room.duration,
        expiresAt: room.expiresAt,
        createdAt: room.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function joinRoom(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { code, alias: userAlias } = req.body;
    const cleanCode = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

    const room = await AnonymousRoom.findOne({
      code: cleanCode,
      isActive: true,
      expiresAt: { $gt: new Date() },
    });

    if (!room) {
      res.status(404).json({
        success: false,
        message: 'Room not found, closed, or expired.',
      });
      return;
    }

    // Prune stale pre-socket entries older than 60s before checking capacity
    const staleThreshold = Date.now() - 60 * 1000;
    const activeParticipants = room.participants.filter(
      (p) => Boolean(p.socketId) || new Date(p.joinedAt).getTime() > staleThreshold
    );
    if (activeParticipants.length !== room.participants.length) {
      room.participants = activeParticipants;
    }

    if (room.participants.length >= MAX_ROOM_PARTICIPANTS) {
      res.status(403).json({
        success: false,
        message: `Room is full (maximum ${MAX_ROOM_PARTICIPANTS} participants).`,
      });
      return;
    }

    const assignedAlias = userAlias?.trim() || getRandomAlias();
    let finalAlias = assignedAlias;
    while (room.participants.some((p) => p.alias === finalAlias)) {
      finalAlias = `${assignedAlias} (${crypto.randomInt(10, 100)})`;
    }

    room.participants.push({
      alias: finalAlias,
      joinedAt: new Date(),
    });

    await room.save();

    res.status(200).json({
      success: true,
      data: {
        code: room.code,
        name: room.name,
        alias: finalAlias,
        duration: room.duration,
        expiresAt: room.expiresAt,
        participantsCount: room.participants.length,
        messages: room.messages.slice(-50),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getRoomDetails(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cleanCode = (req.params.code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

    const room = await AnonymousRoom.findOne({
      code: cleanCode,
      isActive: true,
      expiresAt: { $gt: new Date() },
    });

    if (!room) {
      res.status(404).json({
        success: false,
        message: 'Room not found or expired',
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        code: room.code,
        name: room.name,
        expiresAt: room.expiresAt,
        peopleCount: room.participants.length,
        messagesCount: room.messages.length,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getRecentRooms(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Only return rooms created by the authenticated user to avoid leaking strangers' room codes
    if (!req.user) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    const rooms = await AnonymousRoom.find({
      creator: req.user._id,
      isActive: true,
      expiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1 })
      .limit(5);

    const formatted = rooms.map((r) => ({
      code: r.code,
      name: r.name,
      people: r.participants.length,
      expiresAt: r.expiresAt,
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error) {
    next(error);
  }
}
