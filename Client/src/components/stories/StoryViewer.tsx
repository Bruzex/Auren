import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
  HeartIcon,
  SendIcon,
  XIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  Loader2Icon,
} from 'lucide-react';
import { Avatar } from '../Avatar';
import { storyService, type StoryLikersResponse } from '../../services/stories';
import { chatService } from '../../services/chat';
import { getApiErrorMessage } from '../../services/api';
import { textStyles } from '../../data/storyTools';
import { useAuth } from '../../context/AuthContext';
import type { UserStoryGroup, Story } from '../../types/social';

type StoryViewerProps = {
  storyGroups: UserStoryGroup[];
  userIndex: number | null;
  onUserIndexChange: (index: number) => void;
  onClose: () => void;
  onViewed: (id: string) => void;
};

const DURATION = 5000;
const TICK = 50;

const userCardVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 320 : -320,
    opacity: 0,
    scale: 0.92,
    rotateY: direction > 0 ? 12 : -12,
  }),
  center: {
    x: 0,
    opacity: 1,
    scale: 1,
    rotateY: 0,
    transition: {
      duration: 0.28,
      ease: [0.23, 1, 0.32, 1],
    },
  },
  exit: (direction: number) => ({
    x: direction > 0 ? -320 : 320,
    opacity: 0,
    scale: 0.92,
    rotateY: direction > 0 ? -12 : 12,
    transition: {
      duration: 0.24,
      ease: [0.23, 1, 0.32, 1],
    },
  }),
};

export function StoryViewer({
  storyGroups,
  userIndex,
  onUserIndexChange,
  onClose,
  onViewed,
}: StoryViewerProps) {
  const { user: authUser } = useAuth();

  const [currentStoryIndex, setCurrentStoryIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reply, setReply] = useState('');
  const [replyNotice, setReplyNotice] = useState<string | null>(null);
  const [replySending, setReplySending] = useState(false);

  const [likesState, setLikesState] = useState<Record<string, { isLiked: boolean; count: number }>>(
    {}
  );
  const [showLikesSheet, setShowLikesSheet] = useState(false);
  const [likers, setLikers] = useState<StoryLikersResponse[]>([]);
  const [loadingLikers, setLoadingLikers] = useState(false);

  const currentGroup = userIndex !== null ? storyGroups[userIndex] : null;
  const stories = currentGroup?.stories || [];
  const currentStory: Story | null = stories[currentStoryIndex] || null;
  const currentStoryId = currentStory?.id;

  const isStoryOwner = Boolean(
    authUser?.id &&
      currentGroup &&
      currentStory &&
      (currentGroup.userId === authUser.id || currentStory.userId === authUser.id)
  );

  // Reset story index when active user group changes
  useEffect(() => {
    setCurrentStoryIndex(0);
    setProgress(0);
    setReplyNotice(null);
    setShowLikesSheet(false);
  }, [userIndex]);

  // Record view & initialize like state when active story changes
  useEffect(() => {
    if (!currentStory || !currentStoryId) return;
    setProgress(0);
    setReplyNotice(null);
    setShowLikesSheet(false);
    onViewed(currentStoryId);

    setLikesState((prev) => {
      if (prev[currentStoryId] !== undefined) return prev;
      return {
        ...prev,
        [currentStoryId]: {
          isLiked: Boolean(currentStory.isLiked),
          count: currentStory.likesCount || 0,
        },
      };
    });
  }, [currentStoryId, currentStory, onViewed]);

  const goToNextUser = useCallback(() => {
    if (userIndex === null) return;
    if (userIndex < storyGroups.length - 1) {
      setDirection(1);
      onUserIndexChange(userIndex + 1);
    } else {
      onClose();
    }
  }, [userIndex, storyGroups.length, onUserIndexChange, onClose]);

  const goToPrevUser = useCallback(() => {
    if (userIndex === null) return;
    if (userIndex > 0) {
      setDirection(-1);
      onUserIndexChange(userIndex - 1);
    } else {
      setProgress(0);
    }
  }, [userIndex, onUserIndexChange]);

  const goNextStory = useCallback(() => {
    if (currentStoryIndex < stories.length - 1) {
      setCurrentStoryIndex((prev) => prev + 1);
      setProgress(0);
    } else {
      goToNextUser();
    }
  }, [currentStoryIndex, stories.length, goToNextUser]);

  const goPrevStory = useCallback(() => {
    if (currentStoryIndex > 0) {
      setCurrentStoryIndex((prev) => prev - 1);
      setProgress(0);
    } else {
      goToPrevUser();
    }
  }, [currentStoryIndex, goToPrevUser]);

  const openLikesSheet = useCallback(async () => {
    if (!currentStoryId) return;
    setShowLikesSheet(true);
    setLoadingLikers(true);
    try {
      const data = await storyService.getStoryLikes(currentStoryId);
      setLikers(data);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('Failed to load story likes:', err);
      }
    } finally {
      setLoadingLikers(false);
    }
  }, [currentStoryId]);

  // Auto-progress timer
  useEffect(() => {
    if (userIndex === null || paused || showLikesSheet || !currentStoryId) return;

    const timer = window.setInterval(() => {
      setProgress((p) => {
        if (p >= 1) {
          goNextStory();
          return 0;
        }
        return p + TICK / DURATION;
      });
    }, TICK);

    return () => window.clearInterval(timer);
  }, [userIndex, paused, showLikesSheet, currentStoryId, goNextStory]);

  // Keyboard navigation
  useEffect(() => {
    if (userIndex === null) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showLikesSheet) {
          setShowLikesSheet(false);
        } else {
          onClose();
        }
      }
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') goNextStory();
      if (e.key === 'ArrowLeft') goPrevStory();
      if (e.key === 'ArrowDown' && showLikesSheet) setShowLikesSheet(false);
      if (e.key === 'ArrowUp' && isStoryOwner) void openLikesSheet();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [userIndex, showLikesSheet, isStoryOwner, onClose, goNextStory, goPrevStory, openLikesSheet]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const threshold = 60;
    if (info.offset.x < -threshold) {
      goToNextUser();
    } else if (info.offset.x > threshold) {
      goToPrevUser();
    } else if (info.offset.y < -70 && isStoryOwner) {
      void openLikesSheet();
    }
  };

  const handleToggleLike = async () => {
    if (!currentStory) return;
    const storyId = currentStory.id;
    const current = likesState[storyId] || {
      isLiked: Boolean(currentStory.isLiked),
      count: currentStory.likesCount || 0,
    };

    const nextLiked = !current.isLiked;
    const nextCount = Math.max(0, current.count + (nextLiked ? 1 : -1));

    setLikesState((prev) => ({
      ...prev,
      [storyId]: { isLiked: nextLiked, count: nextCount },
    }));

    try {
      const res = await storyService.likeStory(storyId);
      setLikesState((prev) => ({
        ...prev,
        [storyId]: { isLiked: res.isLiked, count: res.likesCount },
      }));
    } catch {
      setLikesState((prev) => ({
        ...prev,
        [storyId]: current,
      }));
    }
  };

  const sendReply = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = reply.trim();
    if (!trimmed || !currentGroup || replySending) return;

    try {
      setReplySending(true);
      const conv = await chatService.getOrCreateConversation(currentGroup.userId);
      await chatService.sendMessage(conv.id, {
        text: currentStory?.caption
          ? `Replied to your story (“${currentStory.caption.slice(0, 40)}”): ${trimmed}`
          : `Replied to your story: ${trimmed}`,
      });
      setReply('');
      setReplyNotice('Reply sent');
    } catch (err) {
      setReplyNotice(getApiErrorMessage(err, 'Follow each other to reply directly.'));
    } finally {
      setReplySending(false);
      setPaused(false);
    }
  };

  if (userIndex === null || !currentGroup || !currentStory) return null;

  const storyOwner = currentGroup.user;
  const activeLikes = likesState[currentStory.id] || {
    isLiked: Boolean(currentStory.isLiked),
    count: currentStory.likesCount || 0,
  };
  const isGradient =
    currentStory.image?.startsWith('linear-gradient') ||
    currentStory.image?.startsWith('radial-gradient');
  const isTextMode = currentStory.mode === 'text' || isGradient;
  const textStyleClass =
    textStyles.find((s) => s.id === currentStory.textStyle)?.className || 'font-display italic';

  return (
    <AnimatePresence>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Story viewer"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-2xl"
      >
        {userIndex > 0 && (
          <button
            type="button"
            onClick={goToPrevUser}
            aria-label="Previous user stories"
            className="glass absolute left-6 z-20 hidden h-12 w-12 items-center justify-center rounded-full border border-white/10 text-white/80 transition-all hover:scale-105 hover:bg-white/[0.15] hover:text-white active:scale-95 md:flex"
          >
            <ChevronLeftIcon className="h-6 w-6" strokeWidth={2} />
          </button>
        )}

        {userIndex < storyGroups.length - 1 && (
          <button
            type="button"
            onClick={goToNextUser}
            aria-label="Next user stories"
            className="glass absolute right-6 z-20 hidden h-12 w-12 items-center justify-center rounded-full border border-white/10 text-white/80 transition-all hover:scale-105 hover:bg-white/[0.15] hover:text-white active:scale-95 md:flex"
          >
            <ChevronRightIcon className="h-6 w-6" strokeWidth={2} />
          </button>
        )}

        <AnimatePresence initial={false} custom={direction} mode="wait">
          <motion.div
            key={currentGroup.userId}
            custom={direction}
            variants={userCardVariants}
            initial="enter"
            animate="center"
            exit="exit"
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onDragEnd={handleDragEnd}
            className="relative h-[100dvh] w-full overflow-hidden bg-surface md:aspect-[9/16] md:h-[min(92vh,860px)] md:w-auto md:rounded-[32px] md:shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)]"
          >
            {isGradient ? (
              <div
                className="absolute inset-0 h-full w-full"
                style={{ backgroundImage: currentStory.image }}
              />
            ) : (
              <img
                src={currentStory.image}
                alt={currentStory.caption ?? `${storyOwner.name}'s story`}
                className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover"
              />
            )}

            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/70 to-transparent"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/80 to-transparent"
              aria-hidden="true"
            />

            <div className="absolute inset-x-0 top-0 z-20 px-3 pt-[max(env(safe-area-inset-top),12px)]">
              <div className="flex gap-1" aria-hidden="true">
                {stories.map((s, i) => (
                  <span
                    key={s.id}
                    className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25 backdrop-blur-sm"
                  >
                    <span
                      className="block h-full rounded-full bg-white transition-[width] duration-75"
                      style={{
                        width: `${
                          i < currentStoryIndex
                            ? 100
                            : i === currentStoryIndex
                            ? progress * 100
                            : 0
                        }%`,
                      }}
                    />
                  </span>
                ))}
              </div>

              <div className="mt-3 flex items-center justify-between gap-3 px-1">
                <Link
                  to={`/profile/${storyOwner.username || storyOwner.id}`}
                  onClick={onClose}
                  className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-full transition-opacity hover:opacity-90 focus-visible:outline-none"
                >
                  <Avatar user={storyOwner} size={34} online={storyOwner.online} />
                  <p className="min-w-0 flex-1 truncate text-[14px] font-semibold text-white transition-colors group-hover:text-accent-soft">
                    {storyOwner.username}
                    <span className="ml-2 font-normal text-white/60">
                      {currentStory.postedAgo}
                    </span>
                  </p>
                </Link>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close story"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md transition-colors duration-150 hover:bg-black/55 focus-visible:outline-none"
                >
                  <XIcon className="h-5 w-5" strokeWidth={1.8} />
                </button>
              </div>
            </div>

            <button
              type="button"
              aria-label="Previous story"
              onClick={goPrevStory}
              className="absolute bottom-28 left-0 top-24 z-10 w-1/3 focus-visible:outline-none"
            />
            <button
              type="button"
              aria-label="Next story"
              onClick={goNextStory}
              className="absolute bottom-28 right-0 top-24 z-10 w-2/3 focus-visible:outline-none"
            />

            {currentStory.caption &&
              (isTextMode ? (
                <div className="pointer-events-none absolute inset-x-8 top-1/2 z-10 -translate-y-1/2 text-center">
                  <p
                    className={`whitespace-pre-wrap text-[32px] leading-tight drop-shadow-lg ${textStyleClass}`}
                    style={{ color: currentStory.textColor || '#FFFFFF' }}
                  >
                    {currentStory.caption}
                  </p>
                </div>
              ) : (
                <p className="pointer-events-none absolute inset-x-6 bottom-32 z-10 text-center font-display text-[28px] italic leading-tight text-white drop-shadow-lg">
                  {currentStory.caption}
                </p>
              ))}

            <div className="absolute inset-x-0 bottom-0 z-20 px-3 pb-[max(env(safe-area-inset-bottom),14px)]">
              {isStoryOwner ? (
                <div className="flex flex-col items-center gap-2">
                  <motion.button
                    type="button"
                    onClick={() => void openLikesSheet()}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    className="glass flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-[13px] font-medium text-white shadow-lg backdrop-blur-xl transition-colors hover:bg-white/[0.15]"
                  >
                    <HeartIcon
                      className={`h-4 w-4 ${
                        activeLikes.count > 0 ? 'fill-[#FF4B72] text-[#FF4B72]' : 'text-white'
                      }`}
                      strokeWidth={2}
                    />
                    <span>
                      {activeLikes.count === 1 ? '1 like' : `${activeLikes.count} likes`}
                    </span>
                    <ChevronUpIcon className="h-4 w-4 text-label-tertiary" />
                  </motion.button>
                </div>
              ) : (
                <form onSubmit={sendReply} className="flex items-center gap-2">
                  <label className="flex h-12 flex-1 items-center rounded-full border border-white/20 bg-black/35 px-5 backdrop-blur-xl focus-within:border-accent/50">
                    <span className="sr-only">Reply to {storyOwner.username}</span>
                    <input
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      onFocus={() => setPaused(true)}
                      onBlur={() => setPaused(false)}
                      placeholder={replyNotice || `Reply to ${storyOwner.username}…`}
                      className="w-full bg-transparent text-[15px] text-white outline-none placeholder:text-white/60"
                    />
                  </label>

                  {reply.trim() ? (
                    <button
                      type="submit"
                      disabled={replySending}
                      aria-label="Send reply"
                      className="btn-accent flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 disabled:opacity-50"
                    >
                      <SendIcon className="h-5 w-5" strokeWidth={1.8} />
                    </button>
                  ) : (
                    <motion.button
                      type="button"
                      aria-label={activeLikes.isLiked ? 'Unlike story' : 'Like story'}
                      aria-pressed={activeLikes.isLiked}
                      whileTap={{ scale: 0.82 }}
                      onClick={handleToggleLike}
                      className="glass flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/15 text-white transition-colors hover:bg-white/[0.15]"
                    >
                      <HeartIcon
                        className={`h-6 w-6 transition-colors duration-150 ${
                          activeLikes.isLiked
                            ? 'fill-[#FF4B72] text-[#FF4B72] drop-shadow-[0_0_10px_rgba(255,75,114,0.5)]'
                            : 'text-white'
                        }`}
                        strokeWidth={1.8}
                      />
                    </motion.button>
                  )}
                </form>
              )}
            </div>

            <AnimatePresence>
              {showLikesSheet && (
                <div className="absolute inset-0 z-40 flex flex-col justify-end">
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                    onClick={() => setShowLikesSheet(false)}
                  />

                  <motion.div
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
                    className="glass-strong relative z-10 flex max-h-[70%] w-full flex-col rounded-t-[32px] border-t border-white/15 p-5 shadow-2xl backdrop-blur-2xl"
                  >
                    <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-white/20" />

                    <div className="flex items-center justify-between border-b border-hairline pb-3">
                      <div className="flex items-center gap-2">
                        <HeartIcon className="h-5 w-5 fill-[#FF4B72] text-[#FF4B72]" />
                        <h3 className="text-[17px] font-semibold text-white">
                          Likes ({activeLikes.count})
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowLikesSheet(false)}
                        className="rounded-full p-1.5 text-label-secondary hover:text-white"
                      >
                        <XIcon className="h-5 w-5" />
                      </button>
                    </div>

                    <div className="thin-scroll mt-3 max-h-[300px] min-h-[160px] flex-1 overflow-y-auto">
                      {loadingLikers ? (
                        <div className="flex h-36 items-center justify-center">
                          <Loader2Icon className="h-6 w-6 animate-spin text-accent-soft" />
                        </div>
                      ) : likers.length > 0 ? (
                        <ul className="divide-y divide-hairline">
                          {likers.map((u) => (
                            <li key={u.id} className="py-2.5">
                              <Link
                                to={`/profile/${u.username || u.id}`}
                                onClick={onClose}
                                className="group flex items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-white/[0.06]"
                              >
                                <Avatar user={u} size={42} online={u.online} />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[15px] font-semibold text-white transition-colors group-hover:text-accent-soft">
                                    {u.name}
                                  </p>
                                  <p className="truncate text-[13px] text-label-secondary">
                                    @{u.username}
                                  </p>
                                </div>
                                <HeartIcon className="mr-1 h-4 w-4 shrink-0 fill-[#FF4B72] text-[#FF4B72]" />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="flex h-36 flex-col items-center justify-center px-4 text-center">
                          <HeartIcon className="mb-2 h-8 w-8 text-white/20" />
                          <p className="text-[14px] font-medium text-label-secondary">
                            No likes yet
                          </p>
                          <p className="mt-0.5 text-[12px] text-label-tertiary">
                            When people like your story, they&apos;ll appear here.
                          </p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
