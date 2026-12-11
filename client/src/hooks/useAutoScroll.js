import { useEffect, useRef } from 'react';

/**
 * Smoothly scrolls a container to its bottom whenever `deps` change.
 */
export function useAutoScroll(deps = []) {
  const containerRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { containerRef, bottomRef };
}
