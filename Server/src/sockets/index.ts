import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { isOriginAllowed } from '../config/environment.js';
import { socketAuthMiddleware, AuthenticatedSocket } from './socketAuth.js';
import { registerChatHandlers } from './chatHandler.js';
import { registerRoomHandlers } from './roomHandler.js';
import { User } from '../models/User.js';
import { AnonymousRoom } from '../models/AnonymousRoom.js';
import { logger } from '../utils/logger.js';

let ioInstance: Server | null = null;

export function initSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  ioInstance = io;
  io.use(socketAuthMiddleware);

  io.on('connection', (rawSocket: Socket) => {
    const socket = rawSocket as AuthenticatedSocket;
    const user = socket.user;

    logger.info(`Socket connected: ${socket.id} (${user ? user.username : 'Guest'})`);

    // Register event handlers synchronously before any async work so early events on 'connect' are never dropped
    registerChatHandlers(io, socket);
    registerRoomHandlers(io, socket);

    socket.on('disconnect', async () => {
      logger.info(`Socket disconnected: ${socket.id}`);

      if (user) {
        try {
          const remainingSockets = await io.in(`user:${user.id}`).fetchSockets();
          if (remainingSockets.length === 0) {
            const lastSeen = new Date();
            await User.findByIdAndUpdate(user._id, {
              $set: { isOnline: false, lastSeen },
            });

            io.emit('user_status', {
              userId: user.id,
              isOnline: false,
              lastSeen,
            });
          }
        } catch (err) {
          logger.error('Error updating offline status on disconnect:', err);
        }
      }

      try {
        const rooms = await AnonymousRoom.find({ 'participants.socketId': socket.id });
        for (const room of rooms) {
          const leftParticipant = room.participants.find((p) => p.socketId === socket.id);
          room.participants = room.participants.filter((p) => p.socketId !== socket.id);
          if (room.participants.length === 0) {
            room.isActive = false;
            room.messages = [];
          }
          await room.save();
          io.to(`room:${room.code}`).emit('room_user_left', {
            alias: leftParticipant?.alias,
            peopleCount: room.participants.length,
          });
        }
      } catch (err) {
        logger.error('Error cleaning up disconnected room socket:', err);
      }
    });

    if (user) {
      void (async () => {
        try {
          await socket.join(`user:${user.id}`);
          await User.findByIdAndUpdate(user._id, {
            $set: { isOnline: true, lastSeen: new Date() },
          });
          io.emit('user_status', {
            userId: user.id,
            isOnline: true,
          });
        } catch (err) {
          logger.error('Error initializing authenticated socket state:', err);
        }
      })();
    }
  });

  return io;
}

export function getIO(): Server {
  if (!ioInstance) {
    throw new Error('Socket.io has not been initialized yet. Call initSocketServer first.');
  }
  return ioInstance;
}
