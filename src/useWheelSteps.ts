import { useEffect, useRef, type RefObject } from 'react';

/** Turns each wheel notch over the element into one step (+1 up, -1 down). */
export function useWheelSteps<T extends HTMLElement>(
  onSteps: (steps: number) => void,
): RefObject<T | null> {
  const ref = useRef<T>(null);

  useEffect(() => {
    const node = ref.current;
    if (node === null) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) {
        return;
      }
      event.preventDefault();
      onSteps(event.deltaY < 0 ? 1 : -1);
    };
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [onSteps]);

  return ref;
}
