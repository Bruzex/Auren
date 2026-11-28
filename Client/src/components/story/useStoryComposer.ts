import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { cameraFeeds, storyGradients, textColors } from '../../data/storyTools';
import { storyService } from '../../services/stories';
import { getApiErrorMessage } from '../../services/api';
import type { Audience, StoryBackground, StoryMode, StoryPhase, TextStyleId } from '../../types/story';

export function useStoryComposer() {
  const navigate = useNavigate();
  const [mode, setModeState] = useState<StoryMode>('camera');
  const [phase, setPhase] = useState<StoryPhase>('compose');
  const [feed, setFeed] = useState<'rear' | 'front'>('rear');
  const [background, setBackground] = useState<StoryBackground>({
    kind: 'photo',
    src: cameraFeeds.rear,
  });
  const [text, setText] = useState('');
  const [isEditingText, setIsEditingText] = useState(false);
  const [textStyle, setTextStyle] = useState<TextStyleId>('classic');
  const [textColor, setTextColor] = useState(textColors[0]);
  const [flash, setFlash] = useState(false);
  const [audience, setAudience] = useState<Audience | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uploadedFileRef = useRef<File | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const timers = useRef<number[]>([]);

  const revokePreviewUrl = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((t) => window.clearTimeout(t));
      revokePreviewUrl();
    };
  }, []);

  const setMode = (next: StoryMode) => {
    setError(null);
    setModeState(next);
    if (next === 'text') {
      revokePreviewUrl();
      uploadedFileRef.current = null;
      setBackground({ kind: 'gradient', id: storyGradients[0].id });
      setIsEditingText(true);
    } else {
      setBackground({ kind: 'photo', src: cameraFeeds[feed] });
      setIsEditingText(false);
    }
  };

  const flipCamera = () => {
    const next = feed === 'rear' ? 'front' : 'rear';
    setFeed(next);
    setBackground({ kind: 'photo', src: cameraFeeds[next] });
  };

  const capture = () => {
    setError(null);
    setFlash(true);
    timers.current.push(
      window.setTimeout(() => {
        setFlash(false);
        setPhase('review');
      }, 160)
    );
  };

  const upload = (file: File) => {
    setError(null);
    revokePreviewUrl();
    const previewUrl = URL.createObjectURL(file);
    objectUrlRef.current = previewUrl;
    uploadedFileRef.current = file;
    setModeState('camera');
    setBackground({ kind: 'photo', src: previewUrl });
    setPhase('review');
  };

  const retake = () => {
    setError(null);
    revokePreviewUrl();
    uploadedFileRef.current = null;
    setPhase('compose');
    setText('');
    if (mode === 'camera') setBackground({ kind: 'photo', src: cameraFeeds[feed] });
    setIsEditingText(mode === 'text');
  };

  const share = async (target: Audience) => {
    setError(null);
    setIsEditingText(false);
    setAudience(target);
    setPhase('sharing');

    try {
      if (mode === 'camera') {
        if (uploadedFileRef.current) {
          await storyService.createStory({
            file: uploadedFileRef.current,
            caption: text,
            mode: 'camera',
            audience: target,
          });
        } else {
          const photoSrc = background.kind === 'photo' ? background.src : '';
          await storyService.createStory({
            mediaUrl: photoSrc,
            caption: text,
            mode: 'camera',
            audience: target,
          });
        }
      } else {
        const gradientCss =
          background.kind === 'gradient'
            ? storyGradients.find((g) => g.id === background.id)?.css || ''
            : '';
        await storyService.createStory({
          caption: text,
          mode: 'text',
          backgroundGradient: gradientCss,
          textStyle,
          textColor,
          audience: target,
        });
      }
      timers.current.push(window.setTimeout(() => navigate('/'), 1000));
    } catch (err) {
      setPhase('review');
      setError(getApiErrorMessage(err, 'Failed to publish story. Please try again.'));
    }
  };

  return {
    mode,
    phase,
    background,
    text,
    isEditingText,
    textStyle,
    textColor,
    flash,
    audience,
    error,
    setMode,
    setPhase,
    setText,
    setIsEditingText,
    setTextStyle,
    setTextColor,
    setBackground,
    flipCamera,
    capture,
    upload,
    retake,
    share,
    close: () => navigate('/'),
  };
}
