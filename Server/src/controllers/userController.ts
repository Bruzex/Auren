import { Response, NextFunction } from 'express';
import { User } from '../models/User.js';
import { FollowRequest } from '../models/FollowRequest.js';
import { Notification } from '../models/Notification.js';
import { Story } from '../models/Story.js';
import { AuthRequest } from '../middleware/auth.js';
import { getIO } from '../sockets/index.js';
import { escapeRegExp, isValidObjectId } from '../utils/security.js';

export async function searchUsers(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const q = rawQuery.trim().slice(0, 64);
    const currentUserId = req.user!._id;

    if (!q) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    const regex = new RegExp(escapeRegExp(q), 'i');
    const users = await User.find({
      $and: [
        { _id: { $ne: currentUserId } },
        { $or: [{ username: regex }, { fullName: regex }] },
      ],
    })
      .limit(20)
      .select('username fullName avatar bio isOnline lastSeen followers following isPrivate');

    const pendingRequests = await FollowRequest.find({
      from: currentUserId,
      to: { $in: users.map((u) => u._id) },
      status: 'pending',
    }).select('to');
    const pendingTargetSet = new Set(pendingRequests.map((r) => r.to.toString()));
    const myFollowingSet = new Set(req.user!.following.map((id) => id.toString()));

    const results = users.map((u) => {
      let followStatus: 'follow' | 'requested' | 'following' = 'follow';
      if (u.followers.some((f) => f.toString() === currentUserId.toString())) {
        followStatus = 'following';
      } else if (pendingTargetSet.has(u._id.toString())) {
        followStatus = 'requested';
      }

      const mutuals = u.followers.filter((f) => myFollowingSet.has(f.toString())).length;
      const isMutual =
        followStatus === 'following' &&
        u.following.some((f) => f.toString() === currentUserId.toString());

      return {
        id: u.id,
        name: u.fullName,
        username: u.username,
        avatar: u.avatar,
        bio: u.bio,
        online: u.isOnline,
        lastSeen: u.lastSeen,
        mutuals,
        isMutual,
        followStatus,
      };
    });

    res.status(200).json({ success: true, data: results });
  } catch (error) {
    next(error);
  }
}

export async function getSuggestedUsers(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const followingIds = req.user?.following || [];

    const suggested = await User.find({
      _id: { $nin: [...followingIds, currentUserId] },
    })
      .limit(10)
      .select('username fullName avatar bio isOnline lastSeen followers following isPrivate');

    const pendingRequests = await FollowRequest.find({
      from: currentUserId,
      to: { $in: suggested.map((u) => u._id) },
      status: 'pending',
    }).select('to');
    const pendingTargetSet = new Set(pendingRequests.map((r) => r.to.toString()));
    const myFollowingSet = new Set(followingIds.map((id) => id.toString()));

    const results = suggested.map((u) => {
      const followStatus = pendingTargetSet.has(u._id.toString()) ? 'requested' : 'follow';
      const mutuals = u.followers.filter((f) => myFollowingSet.has(f.toString())).length;

      return {
        id: u.id,
        name: u.fullName,
        username: u.username,
        avatar: u.avatar,
        bio: u.bio,
        online: u.isOnline,
        lastSeen: u.lastSeen,
        mutuals,
        isMutual: false,
        followStatus,
      };
    });

    res.status(200).json({ success: true, data: results });
  } catch (error) {
    next(error);
  }
}

export async function getUserProfile(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { username } = req.params;
    const currentUserId = req.user!._id;

    let user = await User.findOne({ username: username.toLowerCase() });
    if (!user && isValidObjectId(username)) {
      user = await User.findById(username);
    }

    if (!user) {
      res.status(404).json({
        success: false,
        message: 'User not found',
      });
      return;
    }

    const isSelf = currentUserId.toString() === user.id;
    let followStatus: 'follow' | 'requested' | 'following' = 'follow';
    if (!isSelf) {
      if (user.followers.some((f) => f.toString() === currentUserId.toString())) {
        followStatus = 'following';
      } else {
        const hasPending = await FollowRequest.exists({
          from: currentUserId,
          to: user._id,
          status: 'pending',
        });
        if (hasPending) followStatus = 'requested';
      }
    }

    const userFollowsTarget =
      req.user!.following.some((f) => f.toString() === user._id.toString()) ?? false;
    const targetFollowsUser =
      user.following.some((f) => f.toString() === currentUserId.toString()) ?? false;
    const isMutual = userFollowsTarget && targetFollowsUser;

    let activeStoriesCount = 0;
    if (isSelf || !user.isPrivate || userFollowsTarget) {
      const storyQuery: Record<string, unknown> = {
        user: user._id,
        expiresAt: { $gt: new Date() },
      };
      if (!isSelf && !isMutual) {
        storyQuery.audience = 'story';
      }
      activeStoriesCount = await Story.countDocuments(storyQuery);
    }

    const myFollowingSet = new Set(req.user!.following.map((id) => id.toString()));
    const mutuals = user.followers.filter((f) => myFollowingSet.has(f.toString())).length;

    res.status(200).json({
      success: true,
      data: {
        id: user.id,
        name: user.fullName,
        username: user.username,
        avatar: user.avatar,
        bio: user.bio,
        online: user.isOnline,
        lastSeen: user.lastSeen,
        isPrivate: user.isPrivate,
        mutuals,
        isMutual,
        stats: {
          followersCount: user.followers.length,
          followingCount: user.following.length,
          storiesCount: activeStoriesCount,
        },
        followStatus,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function toggleFollow(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const targetUserId = req.params.id;
    const currentUser = req.user!;

    if (!isValidObjectId(targetUserId)) {
      res.status(400).json({ success: false, message: 'Invalid user identifier.' });
      return;
    }

    if (currentUser.id === targetUserId) {
      res.status(400).json({
        success: false,
        message: 'You cannot follow yourself.',
      });
      return;
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      res.status(404).json({
        success: false,
        message: 'User to follow not found.',
      });
      return;
    }

    const isFollowing = currentUser.following.some((id) => id.toString() === targetUserId);

    if (isFollowing) {
      currentUser.following = currentUser.following.filter((id) => id.toString() !== targetUserId);
      targetUser.followers = targetUser.followers.filter((id) => id.toString() !== currentUser.id);
      await Promise.all([currentUser.save(), targetUser.save()]);

      res.status(200).json({
        success: true,
        message: `Unfollowed @${targetUser.username}`,
        data: { followStatus: 'follow' },
      });
      return;
    }

    const existingRequest = await FollowRequest.findOne({
      from: currentUser._id,
      to: targetUser._id,
      status: 'pending',
    });

    if (existingRequest) {
      await FollowRequest.findByIdAndDelete(existingRequest._id);
      await Notification.deleteMany({
        recipient: targetUser._id,
        sender: currentUser._id,
        type: 'follow_request',
      });

      res.status(200).json({
        success: true,
        message: `Cancelled follow request to @${targetUser.username}`,
        data: { followStatus: 'follow' },
      });
      return;
    }

    if (targetUser.isPrivate) {
      const request = await FollowRequest.create({
        from: currentUser._id,
        to: targetUser._id,
        status: 'pending',
      });

      await Notification.create({
        recipient: targetUser._id,
        sender: currentUser._id,
        type: 'follow_request',
        data: { requestId: request._id },
      });

      try {
        const io = getIO();
        io.to(`user:${targetUser.id}`).emit('new_notification', {
          type: 'follow_request',
          sender: {
            id: currentUser.id,
            name: currentUser.fullName,
            username: currentUser.username,
            avatar: currentUser.avatar,
          },
        });
      } catch {
        // Socket unavailable outside HTTP+WS runtime
      }

      res.status(200).json({
        success: true,
        message: `Sent follow request to @${targetUser.username}`,
        data: { followStatus: 'requested' },
      });
      return;
    }

    currentUser.following.push(targetUser._id);
    targetUser.followers.push(currentUser._id);
    await Promise.all([currentUser.save(), targetUser.save()]);

    await Notification.create({
      recipient: targetUser._id,
      sender: currentUser._id,
      type: 'follow',
    });

    try {
      const io = getIO();
      io.to(`user:${targetUser.id}`).emit('new_notification', {
        type: 'follow',
        sender: {
          id: currentUser.id,
          name: currentUser.fullName,
          username: currentUser.username,
          avatar: currentUser.avatar,
        },
      });
    } catch {
      // Socket unavailable outside HTTP+WS runtime
    }

    res.status(200).json({
      success: true,
      message: `Now following @${targetUser.username}`,
      data: { followStatus: 'following' },
    });
  } catch (error) {
    next(error);
  }
}

export async function getPendingRequests(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const requests = await FollowRequest.find({
      to: req.user!._id,
      status: 'pending',
    })
      .sort({ createdAt: -1 })
      .populate('from', 'username fullName avatar bio isOnline lastSeen followers');

    const myFollowingSet = new Set(req.user!.following.map((id) => id.toString()));

    const results = requests
      .filter((r: any) => Boolean(r.from))
      .map((r: any) => {
        const sender = r.from;
        const mutuals =
          sender.followers?.filter((f: any) => myFollowingSet.has(f.toString())).length || 0;

        return {
          id: r.id,
          userId: sender.id,
          user: {
            id: sender.id,
            name: sender.fullName,
            username: sender.username,
            avatar: sender.avatar,
            mutuals,
          },
          time: r.createdAt,
        };
      });

    res.status(200).json({ success: true, data: results });
  } catch (error) {
    next(error);
  }
}

export async function acceptFollowRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid request identifier.' });
      return;
    }

    const request = await FollowRequest.findOne({
      _id: id,
      to: req.user!._id,
      status: 'pending',
    });

    if (!request) {
      res.status(404).json({
        success: false,
        message: 'Follow request not found or already resolved.',
      });
      return;
    }

    request.status = 'accepted';
    await request.save();

    const sender = await User.findById(request.from);
    const recipient = req.user!;

    if (sender) {
      if (!sender.following.some((fid) => fid.toString() === recipient.id)) {
        sender.following.push(recipient._id);
        await sender.save();
      }
      if (!recipient.followers.some((fid) => fid.toString() === sender.id)) {
        recipient.followers.push(sender._id);
        await recipient.save();
      }

      await Notification.create({
        recipient: sender._id,
        sender: recipient._id,
        type: 'follow_accept',
      });

      try {
        const io = getIO();
        io.to(`user:${sender.id}`).emit('new_notification', {
          type: 'follow_accept',
          sender: {
            id: recipient.id,
            name: recipient.fullName,
            username: recipient.username,
            avatar: recipient.avatar,
          },
        });
      } catch {
        // Socket unavailable outside HTTP+WS runtime
      }
    }

    res.status(200).json({
      success: true,
      message: 'Follow request accepted.',
    });
  } catch (error) {
    next(error);
  }
}

export async function rejectFollowRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid request identifier.' });
      return;
    }

    const request = await FollowRequest.findOne({
      _id: id,
      to: req.user!._id,
      status: 'pending',
    });

    if (!request) {
      res.status(404).json({
        success: false,
        message: 'Follow request not found or already resolved.',
      });
      return;
    }

    request.status = 'rejected';
    await request.save();

    res.status(200).json({
      success: true,
      message: 'Follow request rejected.',
    });
  } catch (error) {
    next(error);
  }
}

export async function getFollowers(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid user identifier.' });
      return;
    }

    const user = await User.findById(id).populate(
      'followers',
      'username fullName avatar bio isOnline lastSeen'
    );

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const currentUserId = req.user!._id.toString();
    const isSelf = user.id === currentUserId;
    const isFollower = user.followers.some((f: any) => f.id === currentUserId);
    if (user.isPrivate && !isSelf && !isFollower) {
      res.status(403).json({
        success: false,
        message: 'This account is private. Follow to view followers.',
      });
      return;
    }

    const followers = (user.followers as any[]).map((f) => ({
      id: f.id,
      name: f.fullName,
      username: f.username,
      avatar: f.avatar,
      bio: f.bio,
      online: f.isOnline,
      lastSeen: f.lastSeen,
    }));

    res.status(200).json({ success: true, data: followers });
  } catch (error) {
    next(error);
  }
}

export async function getFollowing(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid user identifier.' });
      return;
    }

    const user = await User.findById(id).populate(
      'following',
      'username fullName avatar bio isOnline lastSeen'
    );

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const currentUserId = req.user!._id.toString();
    const isSelf = user.id === currentUserId;
    const isFollower = user.followers.some((f) => f.toString() === currentUserId);
    if (user.isPrivate && !isSelf && !isFollower) {
      res.status(403).json({
        success: false,
        message: 'This account is private. Follow to view following.',
      });
      return;
    }

    const following = (user.following as any[]).map((f) => ({
      id: f.id,
      name: f.fullName,
      username: f.username,
      avatar: f.avatar,
      bio: f.bio,
      online: f.isOnline,
      lastSeen: f.lastSeen,
    }));

    res.status(200).json({ success: true, data: following });
  } catch (error) {
    next(error);
  }
}
