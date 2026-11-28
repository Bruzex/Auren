import { Server } from 'socket.io';
import { AuthenticatedSocket } from './socketAuth.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { logger } from '../utils/logger.js';
import { isSafeMediaUrl, isValidObjectId } from '../utils/security.js';

export function registerChatHandlers(io: Server, socket: AuthenticatedSocket): void {
  // Join a direct chat room ONLY if authenticated and a verified participant
  socket.on('join_chat', async (conversationId: string) => {
    try {
      if (!socket.user || !isValidObjectId(conversationId)) return;

      const isParticipant = await Conversation.exists({
        _id: conversationId,
        participants: socket.user._id,
      });

      if (!isParticipant) {
        socket.emit('chat_error', { message: 'Access denied to conversation.' });
        return;
      }

      await socket.join(`chat:${conversationId}`);
      logger.debug(`Socket ${socket.id} joined chat:${conversationId}`);
    } catch (err) {
      logger.error('Error in join_chat handler:', err);
    }
  });

  // Leave a direct chat room
  socket.on('leave_chat', (conversationId: string) => {
    if (!conversationId) return;
    void socket.leave(`chat:${conversationId}`);
  });

  // Real-time message sending over Socket.io
  socket.on(
    'send_message',
    async (payload: {
      conversationId: string;
      content: string;
      type?: 'text' | 'image' | 'voice';
      mediaUrl?: string;
    }) => {
      try {
        if (!socket.user) {
          socket.emit('error', { message: 'Authentication required to send messages.' });
          return;
        }

        const { conversationId, content, type = 'text', mediaUrl } = payload || {};
        if (!isValidObjectId(conversationId)) {
          socket.emit('error', { message: 'Invalid conversation identifier.' });
          return;
        }

        const trimmed = typeof content === 'string' ? content.trim() : '';
        if (!trimmed && !mediaUrl) {
          socket.emit('error', { message: 'Message cannot be empty.' });
          return;
        }
        if (trimmed.length > 4000) {
          socket.emit('error', { message: 'Message exceeds maximum length of 4000 characters.' });
          return;
        }
        if (mediaUrl && !isSafeMediaUrl(mediaUrl)) {
          socket.emit('error', { message: 'Invalid attachment URL.' });
          return;
        }

        const currentUserId = socket.user._id;
        const conversation = await Conversation.findById(conversationId);
        if (
          !conversation ||
          !conversation.participants.some((p) => p.toString() === currentUserId.toString())
        ) {
          socket.emit('error', { message: 'Conversation not found or access denied.' });
          return;
        }

        const safeType = ['text', 'image', 'voice'].includes(type) ? type : 'text';
        const finalContent =
          trimmed || (safeType === 'image' ? 'Sent a photo' : 'Sent an attachment');

        const message = await Message.create({
          sender: currentUserId,
          conversation: conversation._id,
          content: finalContent,
          type: safeType,
          mediaUrl,
          seen: false,
          seenBy: [currentUserId],
        });

        conversation.lastMessage = {
          text: message.content,
          sender: currentUserId,
          createdAt: message.createdAt,
          type: message.type,
        };

        conversation.participants.forEach((p) => {
          const pid = p.toString();
          if (pid !== currentUserId.toString()) {
            const current = conversation.unreadCounts?.get(pid) || 0;
            conversation.unreadCounts?.set(pid, current + 1);
          }
        });

        await conversation.save();

        const messageData = {
          id: message.id,
          conversationId,
          text: message.content,
          type: message.type,
          mediaUrl: message.mediaUrl,
          time: message.createdAt,
          status: 'delivered',
          senderId: socket.user.id,
          sender: {
            id: socket.user.id,
            name: socket.user.fullName,
            username: socket.user.username,
            avatar: socket.user.avatar,
          },
        };

        io.to(`chat:${conversationId}`).emit('new_message', messageData);

        conversation.participants.forEach((p) => {
          if (p.toString() !== currentUserId.toString()) {
            io.to(`user:${p.toString()}`).emit('conversation_updated', {
              conversationId: conversation.id,
              lastMessage: message.content,
              time: message.createdAt,
              sender: {
                id: socket.user!.id,
                name: socket.user!.fullName,
              },
            });
          }
        });
      } catch (err) {
        logger.error('Error in send_message socket handler:', err);
        socket.emit('error', { message: 'Failed to deliver message' });
      }
    }
  );

  // Typing indicators — restricted to verified joined conversation rooms
  socket.on('typing_start', ({ conversationId }: { conversationId: string }) => {
    if (!socket.user || !conversationId || !socket.rooms.has(`chat:${conversationId}`)) return;
    socket.to(`chat:${conversationId}`).emit('user_typing', {
      conversationId,
      userId: socket.user.id,
      name: socket.user.fullName,
      isTyping: true,
    });
  });

  socket.on('typing_stop', ({ conversationId }: { conversationId: string }) => {
    if (!socket.user || !conversationId || !socket.rooms.has(`chat:${conversationId}`)) return;
    socket.to(`chat:${conversationId}`).emit('user_typing', {
      conversationId,
      userId: socket.user.id,
      name: socket.user.fullName,
      isTyping: false,
    });
  });

  // Read receipts — restricted to verified participants
  socket.on('mark_seen', async ({ conversationId }: { conversationId: string }) => {
    try {
      if (!socket.user || !isValidObjectId(conversationId)) return;
      const currentUserId = socket.user._id;

      const conversation = await Conversation.findOne({
        _id: conversationId,
        participants: currentUserId,
      });
      if (!conversation) return;

      conversation.unreadCounts?.set(currentUserId.toString(), 0);
      await conversation.save();

      await Message.updateMany(
        { conversation: conversationId, sender: { $ne: currentUserId }, seen: false },
        { $set: { seen: true }, $addToSet: { seenBy: currentUserId } }
      );

      io.to(`chat:${conversationId}`).emit('messages_seen', {
        conversationId,
        seenBy: currentUserId.toString(),
      });
    } catch (err) {
      logger.error('Error in mark_seen handler:', err);
    }
  });
}
