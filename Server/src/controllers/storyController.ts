import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { Story, IStory } from '../models/Story.js';
import { User, IUser } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { AuthRequest } from '../middleware/auth.js';
import { cleanupTempFile, processUploadedFile } from '../middleware/upload.js';
import { getIO } from '../sockets/index.js';
import { isSafeMediaUrl, isValidObjectId } from '../utils/security.js';

const createStorySchema = z.object({
  caption: z.string().trim().max(500, 'Caption cannot exceed 500 characters').optional(),
  mode: z.enum(['camera', 'text']).default('camera'),
  textStyle: z.enum(['classic', 'editorial', 'mono']).default('classic'),
  textColor: z.string().trim().max(20).default('#FFFFFF'),
  backgroundGradient: z.string().trim().max(250).default(''),
  audience: z.enum(['story', 'close-friends']).default('story'),
  mediaUrl: z
    .string()
    .trim()
    .refine((val) => val === '' || isSafeMediaUrl(val), 'Invalid media URL')
    .optional(),
});

function canUserViewStory(
  story: IStory,
  author: Pick<IUser, '_id' | 'followers' | 'following' | 'isPrivate'>,
  viewerId: string
): boolean {
  const authorId = author._id.toString();
  if (authorId === viewerId) return true;

  if (story.expiresAt <= new Date()) {
    return false;
  }

  const viewerFollowsAuthor = author.followers.some((f) => f.toString() === viewerId);
  if (author.isPrivate && !viewerFollowsAuthor) {
    return false;
  }

  if (story.audience === 'close-friends') {
    const authorFollowsViewer = author.following.some((f) => f.toString() === viewerId);
    return viewerFollowsAuthor && authorFollowsViewer;
  }

  return true;
}

export async function createStory(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const parsed = createStorySchema.safeParse(req.body || {});
    if (!parsed.success) {
      cleanupTempFile(req.file);
      res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || 'Invalid story payload.',
      });
      return;
    }

    const { caption, mode, textStyle, textColor, backgroundGradient, audience } = parsed.data;

    let mediaUrl = '';
    if (req.file) {
      if (!req.file.mimetype.startsWith('image/')) {
        cleanupTempFile(req.file);
        res.status(400).json({
          success: false,
          message: 'Story upload must be an image file.',
        });
        return;
      }
      mediaUrl = await processUploadedFile(req.file, 'stories');
    } else if (parsed.data.mediaUrl) {
      mediaUrl = parsed.data.mediaUrl;
    }

    if (mode === 'camera' && !mediaUrl) {
      res.status(400).json({
        success: false,
        message: 'Camera story requires an image file or URL',
      });
      return;
    }

    if (mode === 'text' && !caption) {
      res.status(400).json({
        success: false,
        message: 'Text story requires caption text.',
      });
      return;
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const story = await Story.create({
      user: currentUserId,
      mediaUrl,
      caption: caption || '',
      mode,
      textStyle,
      textColor,
      backgroundGradient,
      audience,
      viewers: [],
      expiresAt,
      isArchived: false,
    });

    await story.populate('user', 'username fullName avatar isOnline');

    try {
      const io = getIO();
      const targetAudienceIds =
        audience === 'close-friends'
          ? (req.user!.followers || []).filter((fid) =>
              (req.user!.following || []).some((followingId) => followingId.toString() === fid.toString())
            )
          : req.user!.followers || [];

      targetAudienceIds.forEach((fid) => {
        io.to(`user:${fid.toString()}`).emit('new_story', {
          storyId: story.id,
          user: {
            id: req.user!.id,
            name: req.user!.fullName,
            username: req.user!.username,
            avatar: req.user!.avatar,
          },
        });
      });
    } catch {
      // Socket unavailable outside HTTP+WS runtime
    }

    res.status(201).json({
      success: true,
      message: 'Story published successfully',
      data: story,
    });
  } catch (error) {
    cleanupTempFile(req.file);
    next(error);
  }
}

export async function getStoriesFeed(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const followingIds = req.user?.following || [];
    const relevantUserIds = [...followingIds, currentUserId];
    const now = new Date();

    const activeStories = await Story.find({
      user: { $in: relevantUserIds },
      expiresAt: { $gt: now },
    })
      .sort({ createdAt: -1 })
      .populate('user', 'username fullName avatar isOnline lastSeen following followers isPrivate');

    const groupedByUser = new Map<string, any>();

    for (const story of activeStories) {
      const u: any = story.user;
      if (!u) continue;

      if (!canUserViewStory(story, u, currentUserId.toString())) {
        continue;
      }

      const uid = u._id.toString();
      const hasViewed = story.viewers.some(
        (v) => v.user.toString() === currentUserId.toString()
      );

      if (!groupedByUser.has(uid)) {
        groupedByUser.set(uid, {
          userId: uid,
          user: {
            id: uid,
            name: u.fullName,
            username: u.username,
            avatar: u.avatar,
            online: u.isOnline,
          },
          stories: [],
          allViewed: true,
          latestTime: story.createdAt,
        });
      }

      const hasLiked =
        story.likes?.some((l: any) => l.toString() === currentUserId.toString()) || false;

      const userGroup = groupedByUser.get(uid);
      userGroup.stories.push({
        id: story.id,
        image: story.mediaUrl || story.backgroundGradient,
        caption: story.caption,
        mode: story.mode,
        textStyle: story.textStyle,
        textColor: story.textColor,
        backgroundGradient: story.backgroundGradient,
        audience: story.audience,
        time: story.createdAt,
        viewed: hasViewed,
        viewsCount: uid === currentUserId.toString() ? story.viewers.length : 0,
        likesCount: story.likes?.length || 0,
        isLiked: hasLiked,
      });

      if (!hasViewed) {
        userGroup.allViewed = false;
      }
    }

    const sortedFeed = Array.from(groupedByUser.values()).sort((a, b) => {
      if (a.userId === currentUserId.toString()) return -1;
      if (b.userId === currentUserId.toString()) return 1;
      if (!a.allViewed && b.allViewed) return -1;
      if (a.allViewed && !b.allViewed) return 1;
      return new Date(b.latestTime).getTime() - new Date(a.latestTime).getTime();
    });

    res.status(200).json({ success: true, data: sortedFeed });
  } catch (error) {
    next(error);
  }
}

export async function getUserStories(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { userId } = req.params;
    const currentUserId = req.user!._id;

    if (!isValidObjectId(userId)) {
      res.status(400).json({ success: false, message: 'Invalid user identifier.' });
      return;
    }

    const targetUser = await User.findById(userId).select('followers following isPrivate');
    if (!targetUser) {
      res.status(404).json({ success: false, message: 'User not found.' });
      return;
    }

    const isOwner = targetUser._id.toString() === currentUserId.toString();
    const isFollower = targetUser.followers.some((f) => f.toString() === currentUserId.toString());

    if (!isOwner && targetUser.isPrivate && !isFollower) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    const now = new Date();
    const filter: Record<string, unknown> = { user: userId };
    // Archived (expired) stories are strictly private to the owner
    if (!isOwner) {
      filter.expiresAt = { $gt: now };
    }

    const stories = await Story.find(filter).sort({ createdAt: -1 }).limit(60);

    const visibleStories = stories.filter((s) =>
      canUserViewStory(s, targetUser, currentUserId.toString())
    );

    const formatted = visibleStories.map((s) => {
      const active = s.expiresAt > now;
      const hasViewed = s.viewers.some((v) => v.user.toString() === currentUserId.toString());
      const hasLiked = s.likes?.some((l) => l.toString() === currentUserId.toString()) || false;

      return {
        id: s.id,
        image: s.mediaUrl || s.backgroundGradient,
        caption: s.caption,
        mode: s.mode,
        textStyle: s.textStyle,
        textColor: s.textColor,
        backgroundGradient: s.backgroundGradient,
        views: isOwner ? s.viewers.length : 0,
        likesCount: s.likes?.length || 0,
        isLiked: Boolean(hasLiked),
        label: active ? 'Active' : 'Expired',
        active,
        viewed: hasViewed,
        time: s.createdAt,
        expiresAt: s.expiresAt,
      };
    });

    res.status(200).json({ success: true, data: formatted });
  } catch (error) {
    next(error);
  }
}

export async function viewStory(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid story identifier.' });
      return;
    }

    const story = await Story.findById(id).populate('user', 'followers following isPrivate');
    if (!story) {
      res.status(404).json({ success: false, message: 'Story not found' });
      return;
    }

    const author: any = story.user;
    if (!author || !canUserViewStory(story, author, currentUserId.toString())) {
      res.status(403).json({ success: false, message: 'You do not have access to this story.' });
      return;
    }

    const alreadyViewed = story.viewers.some(
      (v) => v.user.toString() === currentUserId.toString()
    );

    if (!alreadyViewed) {
      story.viewers.push({ user: currentUserId, viewedAt: new Date() });
      await story.save();

      if (author._id.toString() !== currentUserId.toString()) {
        const notif = await Notification.create({
          recipient: author._id,
          sender: currentUserId,
          type: 'story_view',
          data: { storyId: story.id, thumb: story.mediaUrl || undefined },
        });

        try {
          const io = getIO();
          io.to(`user:${author._id.toString()}`).emit('new_notification', {
            id: notif.id,
            type: 'story_view',
            sender: {
              id: req.user!.id,
              name: req.user!.fullName,
              username: req.user!.username,
              avatar: req.user!.avatar,
            },
            storyId: story.id,
          });
        } catch {
          // Socket unavailable outside HTTP+WS runtime
        }
      }
    }

    res.status(200).json({
      success: true,
      message: 'Story view recorded',
      data: {
        viewsCount:
          author._id.toString() === currentUserId.toString() ? story.viewers.length : undefined,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteStory(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid story identifier.' });
      return;
    }

    const story = await Story.findOneAndDelete({ _id: id, user: currentUserId });
    if (!story) {
      res.status(404).json({
        success: false,
        message: 'Story not found or you do not have permission to delete it',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Story deleted successfully',
    });
  } catch (error) {
    next(error);
  }
}

export async function likeStory(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid story identifier.' });
      return;
    }

    const story = await Story.findById(id).populate('user', 'followers following isPrivate');
    if (!story) {
      res.status(404).json({ success: false, message: 'Story not found' });
      return;
    }

    const author: any = story.user;
    if (!author || !canUserViewStory(story, author, currentUserId.toString())) {
      res.status(403).json({ success: false, message: 'You do not have access to this story.' });
      return;
    }

    const alreadyLiked = story.likes.some(
      (uid: any) => uid.toString() === currentUserId.toString()
    );

    if (alreadyLiked) {
      story.likes = story.likes.filter((uid: any) => uid.toString() !== currentUserId.toString());
    } else {
      story.likes.push(currentUserId);

      if (author._id.toString() !== currentUserId.toString()) {
        const notif = await Notification.create({
          recipient: author._id,
          sender: currentUserId,
          type: 'story_like',
          data: { storyId: story.id, thumb: story.mediaUrl || undefined },
        });

        try {
          const io = getIO();
          io.to(`user:${author._id.toString()}`).emit('new_notification', {
            id: notif.id,
            type: 'story_like',
            sender: {
              id: req.user!.id,
              name: req.user!.fullName,
              username: req.user!.username,
              avatar: req.user!.avatar,
            },
            storyId: story.id,
          });
        } catch {
          // Socket unavailable outside HTTP+WS runtime
        }
      }
    }

    await story.save();

    res.status(200).json({
      success: true,
      data: {
        isLiked: !alreadyLiked,
        likesCount: story.likes.length,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getStoryLikes(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.user!._id;
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      res.status(400).json({ success: false, message: 'Invalid story identifier.' });
      return;
    }

    const story = await Story.findById(id).populate('likes', 'username fullName avatar isOnline lastSeen');
    if (!story) {
      res.status(404).json({ success: false, message: 'Story not found' });
      return;
    }

    if (story.user.toString() !== currentUserId.toString()) {
      res.status(403).json({
        success: false,
        message: 'Only the story owner can view the list of likes.',
      });
      return;
    }

    const likes = (story.likes as any[]).map((u) => ({
      id: u._id.toString(),
      name: u.fullName,
      username: u.username,
      avatar: u.avatar,
      online: Boolean(u.isOnline),
    }));

    res.status(200).json({ success: true, data: likes });
  } catch (error) {
    next(error);
  }
}
