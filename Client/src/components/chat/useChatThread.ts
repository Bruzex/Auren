import { useCallback, useEffect, useRef, useState } from 'react';
import { chatService, formatMessageTime } from '../../services/chat';
import { getMediaUrl } from '../../services/api';
import { getSocket, subscribeSocket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';
import { formatClock } from '../../utils/time';
import type { Conversation, Message } from '../../types/social';

interface SocketIncomingMessage {
  id: string;
  conversationId: string;
  from?: 'me' | 'them';
  text: string;
  type?: 'text' | 'image' | 'voice';
  mediaUrl?: string;
  time?: string;
  status?: 'delivered' | 'read';
  senderId?: string;
  sender?: string | { id?: string };
}

export function useChatThread(conversation: Conversation) {
  const { user: currentUser } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number>();
  const initialCountRef = useRef(0);

  // Load message history from backend & mark seen
  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    setIsTyping(false);

    async function loadThread() {
      try {
        const { messages: history } = await chatService.getMessages(conversation.id);
        if (mounted) {
          setMessages(history);
          initialCountRef.current = history.length;
          chatService.markAsSeen(conversation.id).catch(() => undefined);
        }
      } catch (err) {
        if (mounted) {
          setError('Could not load conversation history.');
        }
        if (import.meta.env.DEV) {
          console.warn('Failed to load thread messages:', err);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadThread();

    return () => {
      mounted = false;
    };
  }, [conversation.id]);

  // Subscribe reliably to Socket.io updates for this chat thread
  useEffect(() => {
    let currentSocket: ReturnType<typeof getSocket> = null;

    const handleNewMessage = (msg: SocketIncomingMessage) => {
      if (msg.conversationId !== conversation.id) return;

      const senderObjId = typeof msg.sender === 'object' ? msg.sender?.id : msg.sender;
      const isOwn =
        (msg.senderId && String(msg.senderId) === String(currentUser?.id)) ||
        (senderObjId && String(senderObjId) === String(currentUser?.id)) ||
        msg.from === 'me';

      const formattedTime = msg.time ? formatMessageTime(msg.time) : formatClock(new Date());
      const resolvedMediaUrl = getMediaUrl(msg.mediaUrl);

      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;

        if (isOwn) {
          const tempIndex = prev.findIndex((m) => m.id.startsWith('temp-') && m.text === msg.text);
          if (tempIndex !== -1) {
            const updated = [...prev];
            updated[tempIndex] = {
              id: msg.id,
              from: 'me',
              text: msg.text,
              type: msg.type || 'text',
              mediaUrl: resolvedMediaUrl,
              time: formattedTime,
              status: msg.status || 'delivered',
            };
            return updated;
          }
          return [
            ...prev,
            {
              id: msg.id,
              from: 'me',
              text: msg.text,
              type: msg.type || 'text',
              mediaUrl: resolvedMediaUrl,
              time: formattedTime,
              status: msg.status || 'delivered',
            },
          ];
        }

        return [
          ...prev,
          {
            id: msg.id,
            from: 'them',
            text: msg.text,
            type: msg.type || 'text',
            mediaUrl: resolvedMediaUrl,
            time: formattedTime,
            status: msg.status || 'delivered',
          },
        ];
      });

      if (!isOwn) {
        setIsTyping(false);
        chatService.markAsSeen(conversation.id).catch(() => undefined);
        currentSocket?.emit('mark_seen', { conversationId: conversation.id });
      }
    };

    const handleUserTyping = (data: {
      conversationId: string;
      userId?: string;
      isTyping: boolean;
    }) => {
      if (data.conversationId === conversation.id && data.userId !== currentUser?.id) {
        setIsTyping(data.isTyping);
      }
    };

    const handleMessagesSeen = (data: { conversationId: string; seenBy?: string }) => {
      if (data.conversationId === conversation.id && data.seenBy !== currentUser?.id) {
        setMessages((prev) => prev.map((m) => (m.from === 'me' ? { ...m, status: 'read' } : m)));
      }
    };

    const attach = (socket: NonNullable<ReturnType<typeof getSocket>>) => {
      socket.emit('join_chat', conversation.id);
      socket.emit('mark_seen', { conversationId: conversation.id });
      socket.on('new_message', handleNewMessage);
      socket.on('user_typing', handleUserTyping);
      socket.on('messages_seen', handleMessagesSeen);
    };

    const detach = (socket: ReturnType<typeof getSocket>) => {
      if (!socket) return;
      socket.emit('leave_chat', conversation.id);
      socket.off('new_message', handleNewMessage);
      socket.off('user_typing', handleUserTyping);
      socket.off('messages_seen', handleMessagesSeen);
    };

    const unsubscribe = subscribeSocket((socket) => {
      if (currentSocket && currentSocket !== socket) {
        detach(currentSocket);
      }
      currentSocket = socket;
      if (socket) {
        detach(socket);
        attach(socket);
      }
    });

    return () => {
      unsubscribe();
      detach(currentSocket);
      if (typingTimerRef.current) {
        window.clearTimeout(typingTimerRef.current);
      }
    };
  }, [conversation.id, currentUser?.id]);

  // Auto-scroll on new message
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, isTyping]);

  // Emit typing indicator to socket
  const onTyping = useCallback(() => {
    const socket = getSocket();
    if (!socket) return;

    socket.emit('typing_start', { conversationId: conversation.id });

    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
    }

    typingTimerRef.current = window.setTimeout(() => {
      getSocket()?.emit('typing_stop', { conversationId: conversation.id });
    }, 1800);
  }, [conversation.id]);

  // Send message via REST so MongoDB persistence + media uploads stay unified
  const send = useCallback(
    async (text: string, file?: File) => {
      const socket = getSocket();
      if (socket) {
        socket.emit('typing_stop', { conversationId: conversation.id });
      }
      if (typingTimerRef.current) {
        window.clearTimeout(typingTimerRef.current);
      }

      const tempId = `temp-${Date.now()}`;
      const optimisticMsg: Message = {
        id: tempId,
        from: 'me',
        text: text || (file ? 'Sent a photo' : ''),
        type: file ? (file.type.startsWith('audio') ? 'voice' : 'image') : 'text',
        time: formatClock(new Date()),
        status: 'delivered',
      };

      setMessages((prev) => [...prev, optimisticMsg]);

      try {
        const realMsg = await chatService.sendMessage(conversation.id, {
          text,
          file,
          type: optimisticMsg.type,
        });

        setMessages((prev) => {
          if (prev.some((m) => m.id === realMsg.id)) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) => (m.id === tempId ? { ...realMsg, from: 'me' } : m));
        });
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, failed: true } : m))
        );
        if (import.meta.env.DEV) {
          console.warn('Failed to send message:', err);
        }
      }
    },
    [conversation.id]
  );

  return {
    messages,
    loading,
    error,
    isTyping,
    send,
    onTyping,
    scrollRef,
    initialCount: initialCountRef.current,
  };
}
