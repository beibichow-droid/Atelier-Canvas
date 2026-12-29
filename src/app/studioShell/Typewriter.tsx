import { useEffect, useMemo, useRef, useState } from 'react';

export const HOME_TYPEWRITER_PARAMS = {
    typingSpeed: 55,
    pauseDuration: 1100,
    deletingSpeed: 22,
} as const;

type Phase = 'typing' | 'pausing' | 'deleting';

export function Typewriter({
    text,
    className = '',
    onActiveIndexChange,
}: {
    text: string[];
    className?: string;
    onActiveIndexChange?: (index: number) => void;
}) {
    const items = useMemo(() => text.filter(Boolean), [text]);
    const [index, setIndex] = useState(0);
    const [displayed, setDisplayed] = useState('');
    const [phase, setPhase] = useState<Phase>('typing');
    const timer = useRef<number | null>(null);

    useEffect(() => {
        onActiveIndexChange?.(index);
    }, [index, onActiveIndexChange]);

    useEffect(() => {
        const full = items[index] ?? '';
        const clear = () => {
            if (timer.current) window.clearTimeout(timer.current);
            timer.current = null;
        };
        clear();
        if (!full) return undefined;

        if (phase === 'typing') {
            if (displayed === full) {
                timer.current = window.setTimeout(() => setPhase('pausing'), HOME_TYPEWRITER_PARAMS.typingSpeed);
            } else {
                timer.current = window.setTimeout(() => {
                    setDisplayed(full.slice(0, displayed.length + 1));
                }, HOME_TYPEWRITER_PARAMS.typingSpeed);
            }
        } else if (phase === 'pausing') {
            timer.current = window.setTimeout(() => setPhase('deleting'), HOME_TYPEWRITER_PARAMS.pauseDuration);
        } else if (displayed.length === 0) {
            timer.current = window.setTimeout(() => {
                setIndex((prev) => (prev + 1) % Math.max(items.length, 1));
                setPhase('typing');
            }, HOME_TYPEWRITER_PARAMS.deletingSpeed);
        } else {
            timer.current = window.setTimeout(() => {
                setDisplayed(full.slice(0, displayed.length - 1));
            }, HOME_TYPEWRITER_PARAMS.deletingSpeed);
        }

        return clear;
    }, [displayed, index, items, phase]);

    return (
        <span className={className} aria-hidden>
            {displayed}
            <span className="studio-type-cursor">_</span>
        </span>
    );
}
