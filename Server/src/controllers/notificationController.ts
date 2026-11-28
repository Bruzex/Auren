import { Response, NextFunction } from 'express';
import { Notification } from '../models/Notification.js';
import { FollowRequest } from '../models/FollowRequest.js';
import { AuthRequest } from '../middleware/auth.js';
import { isValidObjectId } from '../utils/security.js';

export async function getNotifications(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const followingSet = new Set(req.user!.following.map((id) => id.toString()));

    const notifications = await Notification.find({ recipient: currentUserId })
      .sort({ createdAt: -1 })
      .limit(60)
      .populate('sender', 'username fullName avatar isOnline lastSeen');

    const senderIds = notifications
      .map((n: any) => n.sender?._id)
      .filter(Boolean);

    const pendingRequests = await FollowRequest.find({
      from: currentUserId,
      to: { $in: senderIds },
      status: 'pending',
    }).select('to');
    const pendingSet = new Set(pendingRequests.map((r) => r.to.toString()));

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const formatted = notifications.map((n: any) => {
      const isToday = new Date(n.createdAt) >= startOfToday;
      const sender = n.sender;

      let text = '';
      switch (n.type) {
        case 'follow_request':
          text = 'requested to follow you';
          break;
        case 'follow_accept':
          text = 'accepted your follow request';
          break;
        case 'follow':
          text = 'started following you';
          break;
        case 'story_view':
          text = 'viewed your story';
          break;
        case 'story_like':
          text = 'liked your story';
          break;
        case 'reply':
          text = 'replied to your story';
          break;
        case 'mention':
          text = 'mentioned you in a story';
          break;
        default:
          text = 'interacted with your profile';
      }

      let actorFollowStatus: 'follow' | 'requested' | 'following' = 'follow';
      if (sender) {
        const sid = sender._id.toString();
        if (followingSet.has(sid)) {
          actorFollowStatus = 'following';
        } else if (pendingSet.has(sid)) {
          actorFollowStatus = 'requested';
        }
      }

      return {
        id: n.id,
        group: isToday ? 'Today' : 'This week',
        kind: n.type,
        userIds: sender ? [sender.id] : [],
        user: sender
          ? {
              id: sender.id,
              name: sender.fullName,
              username: sender.username,
              avatar: sender.avatar,
            }
          : undefined,
        actorFollowStatus,
        text,
        read: n.read,
        time: n.createdAt,
        data: n.data,
      };
    });

    res.status(200).json({ success: true, data: formatted });
  } catch (error) {
    next(error);
  }
}

export async function markAsRead(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid notification identifier.' });
      return;
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, recipient: currentUserId },
      { $set: { read: true } }
    );

    if (!updated) {
      res.status(404).json({ success: false, message: 'Notification not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Notification marked as read',
    });
  } catch (error) {
    next(error);
  }
}

export async function markAllAsRead(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;

    await Notification.updateMany(
      { recipient: currentUserId, read: false },
      { $set: { read: true } }
    );

    res.status(200).json({
      success: true,
      message: 'All notifications marked as read',
    });
  } catch (error) {
    next(error);
  }
}
