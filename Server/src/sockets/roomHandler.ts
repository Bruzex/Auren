import { Server } from 'socket.io';
import crypto from 'crypto';
import { AuthenticatedSocket } from './socketAuth.js';
import { AnonymousRoom } from '../models/AnonymousRoom.js';
import { logger } from '../utils/logger.js';

const MAX_ROOM_PARTICIPANTS = 12;

export function registerRoomHandlers(io: Server, socket: AuthenticatedSocket): void {
  socket.on(
    'join_anonymous_room',
    async ({ code, alias }: { code: string; alias: string }) => {
      try {
        const cleanCode = (code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const cleanAlias = (alias || '').trim().slice(0, 30);
        if (!cleanCode || !cleanAlias) {
          socket.emit('room_error', { message: 'Valid room code and alias are required.' });
          return;
        }

        const room = await AnonymousRoom.findOne({
          code: cleanCode,
          isActive: true,
          expiresAt: { $gt: new Date() },
        });

        if (!room) {
          socket.emit('room_error', { message: 'Room not found or expired.' });
          return;
        }

        const existing = room.participants.find((p) => p.alias === cleanAlias);
        if (existing) {
          existing.socketId = socket.id;
        } else {
          if (room.participants.length >= MAX_ROOM_PARTICIPANTS) {
            socket.emit('room_error', { message: 'Room is full.' });
            return;
          }
          room.participants.push({
            alias: cleanAlias,
            socketId: socket.id,
            joinedAt: new Date(),
          });
        }

        await room.save();
        await socket.join(`room:${cleanCode}`);

        io.to(`room:${cleanCode}`).emit('room_user_joined', {
          alias: cleanAlias,
          peopleCount: room.participants.length,
        });

        logger.info(`Anonymous participant joined room ${cleanCode}`);
      } catch (err) {
        logger.error('Error in join_anonymous_room:', err);
        socket.emit('room_error', { message: 'Failed to join room.' });
      }
    }
  );

  socket.on(
    'send_room_message',
    async ({ code, content }: { code: string; alias?: string; content: string }) => {
      try {
        const cleanCode = (code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const cleanContent = typeof content === 'string' ? content.trim() : '';
        if (!cleanCode || !cleanContent) return;

        if (cleanContent.length > 2000) {
          socket.emit('room_error', { message: 'Message exceeds 2000 characters.' });
          return;
        }

        if (!socket.rooms.has(`room:${cleanCode}`)) {
          socket.emit('room_error', { message: 'Join the room before sending messages.' });
          return;
        }

        const room = await AnonymousRoom.findOne({
          code: cleanCode,
          isActive: true,
          expiresAt: { $gt: new Date() },
        });

        if (!room) {
          socket.emit('room_error', { message: 'Room is inactive or closed' });
          return;
        }

        // Derive sender alias from verified socket participant rather than trusting client payload
        const sender = room.participants.find((p) => p.socketId === socket.id);
        if (!sender) {
          socket.emit('room_error', { message: 'Participant session not found in room.' });
          return;
        }

        const newMessage = {
          id: `msg-${crypto.randomUUID()}`,
          alias: sender.alias,
          content: cleanContent,
          createdAt: new Date(),
        };

        room.messages.push(newMessage);
        if (room.messages.length > 200) {
          room.messages = room.messages.slice(-200);
        }
        await room.save();

        io.to(`room:${cleanCode}`).emit('new_room_message', newMessage);
      } catch (err) {
        logger.error('Error in send_room_message:', err);
        socket.emit('room_error', { message: 'Failed to send room message.' });
      }
    }
  );

  socket.on(
    'leave_anonymous_room',
    async ({ code, alias }: { code: string; alias?: string }) => {
      try {
        const cleanCode = (code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (!cleanCode) return;

        await socket.leave(`room:${cleanCode}`);

        const room = await AnonymousRoom.findOne({ code: cleanCode });
        if (room) {
          const hadParticipant = room.participants.some(
            (p) => p.socketId === socket.id || (alias && p.alias === alias && !p.socketId)
          );
          room.participants = room.participants.filter(
            (p) => p.socketId !== socket.id && !(alias && p.alias === alias && !p.socketId)
          );

          if (hadParticipant && room.participants.length === 0) {
            room.isActive = false;
            room.messages = [];
          }

          await room.save();

          io.to(`room:${cleanCode}`).emit('room_user_left', {
            alias,
            peopleCount: room.participants.length,
          });
        }
      } catch (err) {
        logger.error('Error in leave_anonymous_room:', err);
      }
    }
  );
}
