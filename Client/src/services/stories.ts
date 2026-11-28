import { api, getMediaUrl } from './api';
import { formatBackendUser, type BackendUserPayload } from './auth';
import type { ArchivedStory, UserStoryGroup } from '../types/social';

interface BackendStoryItem {
  id: string;
  image: string;
  caption?: string;
  mode?: 'camera' | 'text';
  textStyle?: 'classic' | 'editorial' | 'mono';
  textColor?: string;
  backgroundGradient?: string;
  audience?: 'story' | 'close-friends';
  time: string;
  viewed?: boolean;
  viewsCount?: number;
  likesCount?: number;
  isLiked?: boolean;
}

interface BackendStoryGroup {
  userId: string;
  user?: BackendUserPayload;
  stories?: BackendStoryItem[];
  allViewed?: boolean;
  latestTime: string;
}

interface BackendProfileStory {
  id: string;
  image: string;
  caption?: string;
  mode?: 'camera' | 'text';
  textStyle?: 'classic' | 'editorial' | 'mono';
  textColor?: string;
  backgroundGradient?: string;
  views?: number;
  label?: string;
  active?: boolean;
}

function formatPostedAgo(dateString: string): string {
  try {
    const diff = Date.now() - new Date(dateString).getTime();
    const minutes = Math.floor(diff / (1000 * 60));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  } catch {
    return 'recently';
  }
}

export interface StoryLikersResponse {
  id: string;
  name: string;
  username: string;
  avatar: string;
  online?: boolean;
}

export const storyService = {
  async getStoriesFeed(): Promise<UserStoryGroup[]> {
    const res = await api.get<{ success: boolean; data: BackendStoryGroup[] }>('/stories/feed');
    const feed = res.data.data;

    return feed.map((group) => {
      const formattedUser = group.user ? formatBackendUser(group.user) : undefined;
      return {
        userId: group.userId,
        user: formattedUser || {
          id: group.userId,
          name: 'User',
          username: 'user',
        },
        allViewed: Boolean(group.allViewed),
        latestTime: group.latestTime,
        stories: (group.stories || []).map((s) => ({
          id: s.id,
          userId: group.userId,
          image: getMediaUrl(s.image),
          caption: s.caption,
          mode: s.mode || 'camera',
          textStyle: s.textStyle,
          textColor: s.textColor,
          backgroundGradient: s.backgroundGradient,
          audience: s.audience,
          postedAgo: formatPostedAgo(s.time),
          viewed: Boolean(s.viewed),
          viewsCount: s.viewsCount || 0,
          likesCount: s.likesCount || 0,
          isLiked: Boolean(s.isLiked),
          user: formattedUser,
        })),
      };
    });
  },

  async likeStory(storyId: string): Promise<{ isLiked: boolean; likesCount: number }> {
    const res = await api.post<{ success: boolean; data: { isLiked: boolean; likesCount: number } }>(
      `/stories/${storyId}/like`
    );
    return res.data.data;
  },

  async getStoryLikes(storyId: string): Promise<StoryLikersResponse[]> {
    const res = await api.get<{ success: boolean; data: BackendUserPayload[] }>(
      `/stories/${storyId}/likes`
    );
    return res.data.data.map((u) => ({
      id: u.id || u._id || '',
      name: u.name || u.fullName || 'User',
      username: u.username || 'user',
      avatar: getMediaUrl(u.avatar),
      online: Boolean(u.online ?? u.isOnline),
    }));
  },

  async getUserStories(userId: string): Promise<ArchivedStory[]> {
    const res = await api.get<{ success: boolean; data: BackendProfileStory[] }>(
      `/stories/user/${userId}`
    );
    return res.data.data.map((s) => ({
      id: s.id,
      image: getMediaUrl(s.image),
      caption: s.caption,
      mode: s.mode || 'camera',
      textStyle: s.textStyle,
      textColor: s.textColor,
      backgroundGradient: s.backgroundGradient,
      views: s.views || 0,
      label: s.label || (s.active ? 'Active' : 'Expired'),
      active: Boolean(s.active),
    }));
  },

  async createStory(payload: {
    file?: File;
    mediaUrl?: string;
    caption?: string;
    mode?: 'camera' | 'text';
    textStyle?: string;
    textColor?: string;
    backgroundGradient?: string;
    audience?: 'story' | 'close-friends';
  }): Promise<unknown> {
    if (payload.file) {
      const formData = new FormData();
      formData.append('media', payload.file);
      if (payload.caption) formData.append('caption', payload.caption);
      if (payload.mode) formData.append('mode', payload.mode);
      if (payload.textStyle) formData.append('textStyle', payload.textStyle);
      if (payload.textColor) formData.append('textColor', payload.textColor);
      if (payload.backgroundGradient) formData.append('backgroundGradient', payload.backgroundGradient);
      if (payload.audience) formData.append('audience', payload.audience);

      const res = await api.post('/stories', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data.data;
    }

    const res = await api.post('/stories', payload);
    return res.data.data;
  },

  async viewStory(storyId: string): Promise<void> {
    try {
      await api.post(`/stories/${storyId}/view`);
    } catch {
      // Non-blocking telemetry update
    }
  },

  async deleteStory(storyId: string): Promise<void> {
    await api.delete(`/stories/${storyId}`);
  },
};
