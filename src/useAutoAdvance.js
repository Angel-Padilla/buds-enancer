import { useEffect, useRef, useState } from 'react';

// A short silence between an answer and the next sound, so the change is noticeable.
const NEXT_SOUND_MS = 600;

// Once a test is running, plays the next sound by itself shortly after each answer.
// `waiting` is true while a sound is due and none is playing. Pausing is setRunning(false).
export function useAutoAdvance(waiting, playNext) {
  const [running, setRunning] = useState(false);
  const latest = useRef(playNext);
  latest.current = playNext;

  useEffect(() => {
    if (!running || !waiting) return undefined;
    const timer = setTimeout(() => latest.current(), NEXT_SOUND_MS);
    return () => clearTimeout(timer);
  }, [running, waiting]);

  return [running, setRunning];
}
