export type User = {
  id: string;
  name: string;
  username: string;
  avatar?: string;
  bio?: string;
  online?: boolean;
  isPrivate?: boolean;
  lastSeen?: string;
  mutuals?: number;
  isMutual?: boolean;
};

export type Story = {
  id: string;
  userId: string;
  image: string;
  caption?: string;
  mode?: 'camera' | 'text';
  textStyle?: 'classic' | 'editorial' | 'mono';
  textColor?: string;
  backgroundGradient?: string;
  audience?: 'story' | 'close-friends';
  postedAgo: string;
  viewed: boolean;
  viewsCount?: number;
  likesCount?: number;
  isLiked?: boolean;
  user?: User;
};

export type UserStoryGroup = {
  userId: string;
  user: User;
  stories: Story[];
  allViewed: boolean;
  latestTime: string;
};

export type Conversation = {
  id: string;
  userId: string;
  user?: User;
  lastMessage: string;
  time: string;
  unread: number;
  lastFromMe?: boolean;
  typing?: boolean;
  muted?: boolean;
};

export type Message = {
  id: string;
  from: 'me' | 'them';
  text: string;
  type?: 'text' | 'image' | 'voice';
  mediaUrl?: string;
  time: string;
  status?: 'delivered' | 'read';
  failed?: boolean;
};

export type FollowStatus = 'follow' | 'requested' | 'following';

export type FollowRequest = {
  id: string;
  userId: string;
  user?: User;
  time: string;
};

export type ActivityKind =
  | 'story_view'
  | 'story_like'
  | 'reply'
  | 'follow'
  | 'follow_request'
  | 'follow_accept'
  | 'accepted'
  | 'mention';

export type Activity = {
  id: string;
  group: 'Today' | 'This week';
  kind: ActivityKind;
  userIds: string[];
  user?: User;
  actorFollowStatus?: FollowStatus;
  othersCount?: number;
  text: string;
  read?: boolean;
  time: string;
  thumb?: string;
};

export type RecentSearch = {
  id: string;
  userId: string;
};

export type Highlight = {
  id: string;
  title: string;
  cover: string;
};

export type ArchivedStory = {
  id: string;
  image: string;
  caption?: string;
  mode?: 'camera' | 'text';
  textStyle?: 'classic' | 'editorial' | 'mono';
  textColor?: string;
  backgroundGradient?: string;
  views: number;
  label: string;
  active: boolean;
  focus?: string;
};
