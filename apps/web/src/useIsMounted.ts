import { useCallback, useEffect, useRef } from 'react';

/** Tells whether what sent a request is still on screen when the answer arrives. */
export function useIsMounted(): () => boolean {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useCallback(() => mounted.current, []);
}
