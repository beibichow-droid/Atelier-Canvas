import { useEffect, useRef } from 'react';

/** Retry a transient HTTP image failure without rewriting signed URLs or saved project data. */
export function useRemoteImageRetry(source: string | undefined) {
    const state = useRef({ source, attempts: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined });
    useEffect(() => {
        state.current = { source, attempts: 0, timer: undefined };
        return () => { clearTimeout(state.current.timer); };
    }, [source]);
    return (image: HTMLImageElement): boolean => {
        const current = state.current;
        const failed = image.getAttribute('src') || '';
        if (current.source !== source || !/^https?:\/\//i.test(failed) || current.attempts >= 2) return false;
        if (current.timer !== undefined) return true;
        const delay = [1000, 3000][current.attempts++];
        current.timer = setTimeout(() => {
            current.timer = undefined;
            if (state.current !== current || !image.isConnected || image.getAttribute('src') !== failed) return;
            // Reassigning the same URL retries the request without invalidating signatures/CDN cache keys.
            image.removeAttribute('src');
            image.src = failed;
        }, delay);
        return true;
    };
}
