import { useEffect, useState } from 'react';

export const COMPACT_VIEWPORT_QUERY =
  '(max-width: 860px), (max-height: 460px), ((pointer: coarse) and (max-height: 540px))';
const COARSE_POINTER_QUERY = '(pointer: coarse)';

export interface ViewportCapabilities {
  isCompact: boolean;
  isTouchDevice: boolean;
}

function readViewportCapabilities(): ViewportCapabilities {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return { isCompact: false, isTouchDevice: false };
  }
  return {
    isCompact: window.matchMedia(COMPACT_VIEWPORT_QUERY).matches,
    isTouchDevice: window.matchMedia(COARSE_POINTER_QUERY).matches,
  };
}

export function useCompactViewport(): ViewportCapabilities {
  const [caps, setCaps] = useState<ViewportCapabilities>(readViewportCapabilities);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const compactMql = window.matchMedia(COMPACT_VIEWPORT_QUERY);
    const coarseMql = window.matchMedia(COARSE_POINTER_QUERY);

    const update = () => {
      setCaps({
        isCompact: compactMql.matches,
        isTouchDevice: coarseMql.matches,
      });
    };

    update();
    compactMql.addEventListener('change', update);
    coarseMql.addEventListener('change', update);
    return () => {
      compactMql.removeEventListener('change', update);
      coarseMql.removeEventListener('change', update);
    };
  }, []);

  return caps;
}
