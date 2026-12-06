import { useEffect, useState } from 'react';

export const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

export const BACKDROP_MOTION = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.18, ease: 'easeOut' as const },
};

export const TAB_VIEW_MOTION = {
  initial: { opacity: 0, y: 4 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.15, ease: EASE_OUT_EXPO },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.09, ease: 'easeOut' as const },
  },
};

export const MOBILE_SUBPAGE_MOTION = {
  initial: { opacity: 0, x: 18 },
  animate: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.18, ease: EASE_OUT_EXPO },
  },
  exit: {
    opacity: 0,
    x: 12,
    transition: { duration: 0.1, ease: 'easeOut' as const },
  },
};

export const CONTENT_FADE_IN = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.18, ease: EASE_OUT_EXPO },
};

const MOBILE_MODAL_MOTION = {
  initial: { opacity: 0, y: 48 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 36 },
  transition: { type: 'spring' as const, damping: 32, stiffness: 400, mass: 0.85 },
};

const DESKTOP_MODAL_MOTION = {
  initial: { opacity: 0, y: 16, scale: 0.96 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 12, scale: 0.96 },
  transition: { type: 'spring' as const, damping: 28, stiffness: 360, mass: 0.9 },
};

export function useModalPanelMotion() {
  const [isMobileSheet, setIsMobileSheet] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobileSheet(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return isMobileSheet ? MOBILE_MODAL_MOTION : DESKTOP_MODAL_MOTION;
}
