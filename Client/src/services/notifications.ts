import { api, getMediaUrl } from './api';
import { formatBackendUser, type BackendUserPayload } from './auth';
import type { Activity, FollowStatus } from '../types/social';

interface BackendNotificationPayload {
  id: string;
  group?: 'Today' | 'This week';
  kind?: Activity['kind'];
  userIds?: string[];
  user?: BackendUserPayload;
  actorFollowStatus?: FollowStatus;
  text?: string;
  read?: boolean;
  time?: string;
  data?: { thumb?: string };
}

export const notificationService = {
  async getNotifications(): Promise<Activity[]> {
    const res = await api.get<{ success: boolean; data: BackendNotificationPayload[] }>(
      '/notifications'
    );
    return res.data.data.map((n) => ({
      id: n.id,
      group: n.group || 'Today',
      kind: n.kind || 'follow',
      userIds: n.userIds || [],
      user: n.user ? formatBackendUser(n.user) : undefined,
      actorFollowStatus: n.actorFollowStatus,
      text: n.text || '',
      read: Boolean(n.read),
      time: n.time
        ? new Date(n.time).toLocaleDateString([], { month: 'short', day: 'numeric' })
        : 'recently',
      thumb: n.data?.thumb ? getMediaUrl(n.data.thumb) : undefined,
    }));
  },

  async markAsRead(id: string): Promise<void> {
    await api.put(`/notifications/${id}/read`);
  },

  async markAllAsRead(): Promise<void> {
    await api.put('/notifications/read-all');
  },
};
