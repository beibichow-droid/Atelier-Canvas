import { useEffect, useState } from 'react';
import { formatHarnessElapsed } from './studioHarnessProgress';

/** Current time, re-read every second while `active` (stable while inactive); keep it in leaf components so only they re-render. */
export function useHarnessNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return undefined;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [active]);
    return now;
}

/** Elapsed time since `since`; ticks only while `live`, otherwise frozen at `until` (or render time). */
export function HarnessElapsed({ since, until, live = false }: { since?: number; until?: number; live?: boolean }) {
    const now = useHarnessNow(live);
    const end = live ? now : until || Date.now();
    return <>{formatHarnessElapsed(since ? Math.max(0, end - since) : 0)}</>;
}
