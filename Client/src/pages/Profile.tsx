import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckIcon,
  EyeIcon,
  ImageOffIcon,
  LockIcon,
  PlusIcon,
  ShareIcon,
  LogOutIcon,
  MessageCircleIcon,
  Loader2Icon,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { SegmentedControl } from '../components/SegmentedControl';
import { EmptyState } from '../components/EmptyState';
import { EditProfileSheet } from '../components/profile/EditProfileSheet';
import { useAuth } from '../context/AuthContext';
import { storyService } from '../services/stories';
import { userService, type UserProfileResponse } from '../services/users';
import { chatService } from '../services/chat';
import { getApiErrorMessage } from '../services/api';
import { textStyles } from '../data/storyTools';
import type { ArchivedStory, FollowStatus, User } from '../types/social';

type Tab = 'active' | 'archive';

const tabs = [
  { value: 'active', label: 'Active' },
  { value: 'archive', label: 'Archive' },
] as const;

export function Profile() {
  const { username } = useParams<{ username?: string }>();
  const navigate = useNavigate();
  const { user: authUser, stats: myStats, updateProfile, logout } = useAuth();

  const isSelf = !username || username === authUser?.username || username === authUser?.id;

  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<Tab>('active');
  const [stories, setStories] = useState<ArchivedStory[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const [targetProfile, setTargetProfile] = useState<UserProfileResponse | null>(null);
  const [targetLoading, setTargetLoading] = useState(!isSelf);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [followStatus, setFollowStatus] = useState<FollowStatus>('follow');

  useEffect(() => {
    if (isSelf || !username) {
      setTargetLoading(false);
      setTargetError(null);
      setTargetProfile(null);
      return;
    }

    let mounted = true;
    setTargetLoading(true);
    setTargetError(null);

    userService
      .getUserProfile(username)
      .then((data) => {
        if (!mounted) return;
        setTargetProfile(data);
        setFollowStatus(data.followStatus);
        return storyService.getUserStories(data.id);
      })
      .then((userStories) => {
        if (mounted && userStories) {
          setStories(userStories);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setTargetError('User not found or unavailable');
      })
      .finally(() => {
        if (mounted) setTargetLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [isSelf, username]);

  const loadOwnStories = useCallback(async () => {
    if (!isSelf || !authUser?.id) return;
    try {
      const data = await storyService.getUserStories(authUser.id);
      setStories(data);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('Failed to load user stories:', err);
      }
    }
  }, [isSelf, authUser?.id]);

  useEffect(() => {
    if (isSelf) {
      void loadOwnStories();
    }
  }, [isSelf, loadOwnStories]);

  const handleToggleFollow = async () => {
    if (!targetProfile) return;
    const current = followStatus;
    const optimisticNext: FollowStatus =
      current === 'following' ? 'follow' : current === 'follow' ? 'following' : 'follow';

    setFollowStatus(optimisticNext);
    setTargetProfile((prev) => {
      if (!prev) return null;
      const countDiff = optimisticNext === 'following' ? 1 : current === 'following' ? -1 : 0;
      return {
        ...prev,
        stats: {
          ...prev.stats,
          followersCount: Math.max(0, prev.stats.followersCount + countDiff),
        },
      };
    });

    try {
      const realStatus = await userService.toggleFollow(targetProfile.id);
      setFollowStatus(realStatus);
    } catch {
      setFollowStatus(current);
    }
  };

  const handleStartChat = async () => {
    if (!targetProfile) return;
    try {
      const conv = await chatService.getOrCreateConversation(targetProfile.id);
      navigate(`/chats/${conv.id}`);
    } catch (err) {
      const msg = getApiErrorMessage(
        err,
        'You need to follow each other first before starting a chat.'
      );
      setNotice(msg);
      window.setTimeout(() => setNotice(null), 4000);
    }
  };

  const closeSheet = useCallback(() => setEditing(false), []);

  const share = () => {
    const handle = isSelf ? authUser?.username : targetProfile?.username;
    if (handle) {
      const url = `${window.location.origin}/profile/${handle}`;
      navigator.clipboard?.writeText(url).catch(() => undefined);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  if (targetLoading) {
    return (
      <div className="flex h-[60vh] w-full items-center justify-center">
        <Loader2Icon className="h-8 w-8 animate-spin text-accent-soft" />
      </div>
    );
  }

  if (targetError) {
    return (
      <div className="mx-auto flex h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
        <p className="text-[20px] font-semibold text-label">User Not Found</p>
        <p className="mt-2 text-[14px] text-label-secondary">{targetError}</p>
        <Button variant="glass" size="md" className="mt-6" onClick={() => navigate('/search')}>
          Search other users
        </Button>
      </div>
    );
  }

  const currentUser: User = isSelf
    ? authUser || {
        id: 'unknown',
        name: 'Unknown',
        username: 'unknown',
      }
    : {
        id: targetProfile?.id || '',
        name: targetProfile?.name || 'User',
        username: targetProfile?.username || 'user',
        avatar: targetProfile?.avatar,
        bio: targetProfile?.bio,
        online: targetProfile?.online,
        isPrivate: targetProfile?.isPrivate,
        lastSeen: targetProfile?.lastSeen,
      };

  const isPrivateProfile = isSelf
    ? Boolean(authUser?.isPrivate)
    : Boolean(targetProfile?.isPrivate);

  const displayStats = isSelf
    ? [
        { label: 'Followers', value: myStats?.followersCount ?? 0 },
        { label: 'Following', value: myStats?.followingCount ?? 0 },
        { label: 'Stories', value: myStats?.storiesCount ?? stories.filter((s) => s.active).length },
      ]
    : [
        { label: 'Followers', value: targetProfile?.stats?.followersCount ?? 0 },
        { label: 'Following', value: targetProfile?.stats?.followingCount ?? 0 },
        { label: 'Stories', value: targetProfile?.stats?.storiesCount ?? stories.length },
      ];

  const items = stories.filter((s) => (tab === 'active' ? s.active : !s.active));

  return (
    <div className="relative mx-auto w-full max-w-[880px] px-5 pb-32 pt-[max(env(safe-area-inset-top),32px)] md:px-8 md:pb-12 md:pt-14">
      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: -16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="glass-strong fixed left-1/2 top-6 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full px-5 py-2.5 text-[14px] font-medium text-white shadow-2xl ring-1 ring-white/15"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
            <span>{notice}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <section className="flex flex-col items-center text-center md:flex-row md:items-center md:gap-12 md:text-left">
        <div className="glass shrink-0 rounded-full p-2">
          <Avatar user={currentUser} size={132} online={currentUser.online} />
        </div>
        <div className="mt-6 min-w-0 flex-1 md:mt-0">
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.028em]">
            {currentUser.name}
          </h1>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-[15px] text-label-secondary md:justify-start">
            @{currentUser.username}
            {isPrivateProfile && (
              <LockIcon
                className="h-3.5 w-3.5 text-label-tertiary"
                strokeWidth={1.8}
                aria-label="Private account"
              />
            )}
          </p>
          {currentUser.bio && (
            <p className="mx-auto mt-3 max-w-sm text-[15px] leading-relaxed text-label md:mx-0">
              {currentUser.bio}
            </p>
          )}

          <dl className="mt-6 flex justify-center divide-x divide-hairline md:justify-start">
            {displayStats.map((stat) => (
              <div key={stat.label} className="px-6 first:pl-0 last:pr-0">
                <dt className="sr-only">{stat.label}</dt>
                <dd className="text-[19px] font-semibold tabular-nums tracking-[-0.02em]">
                  {stat.value}
                </dd>
                <span className="text-[13px] text-label-tertiary" aria-hidden="true">
                  {stat.label}
                </span>
              </div>
            ))}
          </dl>

          <div className="mt-7 flex flex-wrap justify-center gap-2 md:justify-start">
            {isSelf ? (
              <>
                <Button
                  variant="glass"
                  size="md"
                  className="min-w-[140px]"
                  onClick={() => setEditing(true)}
                >
                  Edit profile
                </Button>
                <IconButton label={copied ? 'Link copied' : 'Share profile'} onClick={share}>
                  {copied ? (
                    <CheckIcon className="h-[18px] w-[18px] text-online" strokeWidth={2} />
                  ) : (
                    <ShareIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                  )}
                </IconButton>
                <IconButton
                  label="Log out"
                  onClick={logout}
                  className="text-danger hover:border-danger/40"
                >
                  <LogOutIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                </IconButton>
              </>
            ) : (
              <>
                <Button
                  variant={followStatus === 'follow' ? 'primary' : 'glass'}
                  size="md"
                  className="min-w-[130px]"
                  onClick={() => void handleToggleFollow()}
                >
                  {followStatus === 'following'
                    ? 'Following'
                    : followStatus === 'requested'
                    ? 'Requested'
                    : 'Follow'}
                </Button>
                <Button
                  variant="glass"
                  size="md"
                  className="min-w-[120px]"
                  onClick={() => void handleStartChat()}
                >
                  <MessageCircleIcon className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
                  Message
                </Button>
                <IconButton label={copied ? 'Link copied' : 'Share profile'} onClick={share}>
                  {copied ? (
                    <CheckIcon className="h-[18px] w-[18px] text-online" strokeWidth={2} />
                  ) : (
                    <ShareIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                  )}
                </IconButton>
              </>
            )}
          </div>
        </div>
      </section>

      {isSelf && (
        <section aria-labelledby="highlights-heading" className="mt-12">
          <h2 id="highlights-heading" className="sr-only">
            Highlights
          </h2>
          <ul className="no-scrollbar -mx-5 flex gap-5 overflow-x-auto px-5 md:mx-0 md:px-0">
            <li className="shrink-0">
              <Link
                to="/story/new"
                className="flex w-[76px] flex-col items-center gap-2 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full border border-dashed border-white/20 text-label-secondary transition-colors duration-150 hover:border-white/40 hover:text-label">
                  <PlusIcon className="h-6 w-6" strokeWidth={1.5} />
                </span>
                <span className="text-[12px] text-label-secondary">New</span>
              </Link>
            </li>
          </ul>
        </section>
      )}

      <section aria-label="Stories" className="mt-10">
        <div className="flex items-center justify-between gap-4">
          {isSelf ? (
            <SegmentedControl
              options={tabs}
              value={tab}
              onChange={setTab}
              ariaLabel="Story view"
            />
          ) : (
            <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Active stories</h2>
          )}
          <p className="text-[13px] text-label-tertiary">
            {items.length} {items.length === 1 ? 'story' : 'stories'}
          </p>
        </div>
        {items.length > 0 ? (
          <ul className="mt-5 grid grid-cols-3 gap-2 md:gap-3">
            {items.map((s) => {
              const isGradient =
                s.mode === 'text' ||
                s.image?.startsWith('linear-gradient') ||
                s.image?.startsWith('radial-gradient');
              const styleClass =
                textStyles.find((st) => st.id === s.textStyle)?.className || 'font-sans font-semibold';

              return (
                <li
                  key={s.id}
                  className="group relative aspect-[9/16] overflow-hidden rounded-[18px] bg-surface ring-1 ring-white/[0.06]"
                >
                  {isGradient ? (
                    <div
                      className="flex h-full w-full items-center justify-center p-3 text-center"
                      style={{ backgroundImage: s.backgroundGradient || s.image }}
                    >
                      {s.caption && (
                        <p
                          className={`line-clamp-4 text-[14px] leading-snug ${styleClass}`}
                          style={{ color: s.textColor || '#FFFFFF' }}
                        >
                          {s.caption}
                        </p>
                      )}
                    </div>
                  ) : (
                    <img
                      src={s.image}
                      alt={s.caption || ''}
                      className="h-full w-full object-cover transition-transform duration-300 ease-out-expo group-hover:scale-[1.03]"
                    />
                  )}
                  <span
                    className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent"
                    aria-hidden="true"
                  />
                  {isSelf && (
                    <span className="absolute bottom-2.5 left-3 flex items-center gap-1 text-[12px] font-medium text-white">
                      <EyeIcon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                      {s.views}
                    </span>
                  )}
                  <span
                    className={`absolute right-2.5 top-2.5 rounded-full px-2 py-0.5 text-[11px] font-medium backdrop-blur-md ${
                      s.active ? 'bg-iris/25 text-white' : 'bg-black/30 text-white/80'
                    }`}
                  >
                    {s.label}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={ImageOffIcon}
            title={tab === 'active' ? 'No active stories' : 'No archived stories'}
            body={
              tab === 'active'
                ? isSelf
                  ? 'Stories you share stay here for 24 hours.'
                  : `${currentUser.name} has no visible active stories.`
                : isSelf
                ? 'Stories automatically archive after they expire.'
                : 'No archived stories available.'
            }
          />
        )}
      </section>

      {isSelf && (
        <EditProfileSheet
          open={editing}
          user={currentUser}
          onClose={closeSheet}
          onSave={async (next) => {
            const updated = await updateProfile({
              fullName: next.name,
              username: next.username,
              bio: next.bio,
              isPrivate: next.isPrivate,
            });
            setEditing(false);
            if (username && updated.username !== username) {
              navigate(`/profile/${updated.username}`, { replace: true });
            }
          }}
        />
      )}
    </div>
  );
}
