import { useLayoutEffect, useRef, useState } from 'react';
import {
    PILE_EASE_MOVE,
    PILE_EASE_ROTATE,
    PILE_ENTRY,
    PILE_UNSTACK,
    pileEntryTotalMs,
    pileStaggerMs,
    pileUnstackTotalMs,
    prefersBoxSelectStackReducedMotion,
    type BoxSelectStackAnimItem,
    type BoxSelectStackAnimKind,
} from '../../utils/boxSelectStackAnim';
import { PileCardFace } from './PileCardFace';

export function BoxSelectStackAnimLayer({
    items,
    kind,
    isDark,
    onSettled,
}: {
    items: BoxSelectStackAnimItem[];
    kind: BoxSelectStackAnimKind;
    isDark: boolean;
    onSettled: () => void;
}) {
    const [flown, setFlown] = useState(false);
    const settledRef = useRef(false);
    const timing = kind === 'entry' ? PILE_ENTRY : PILE_UNSTACK;
    const budgetMs = kind === 'entry' ? pileEntryTotalMs() : pileUnstackTotalMs(items.length);

    useLayoutEffect(() => {
        settledRef.current = false;
        if (items.length === 0) {
            onSettled();
            return;
        }
        if (prefersBoxSelectStackReducedMotion()) {
            onSettled();
            return;
        }
        setFlown(false);
        let raf2 = 0;
        const raf1 = window.requestAnimationFrame(() => {
            raf2 = window.requestAnimationFrame(() => setFlown(true));
        });
        const timer = window.setTimeout(() => {
            if (settledRef.current) return;
            settledRef.current = true;
            onSettled();
        }, budgetMs);
        return () => {
            window.cancelAnimationFrame(raf1);
            window.cancelAnimationFrame(raf2);
            window.clearTimeout(timer);
        };
    }, [items, onSettled, budgetMs]);

    return (
        <div className="pointer-events-none absolute inset-0 z-[140]" aria-hidden>
            {items.map((item) => {
                const pose = flown ? item.to : item.from;
                const stagger = pileStaggerMs(item.staggerIndex, timing.staggerMs, timing.maxStagger);
                const moveDelay = flown ? stagger : 0;
                const rotateDelay =
                    flown && kind === 'entry' ? stagger + PILE_ENTRY.rotationDelayMs : flown ? stagger : 0;
                const left = pose.cx - pose.width / 2;
                const top = pose.cy - pose.height / 2;
                return (
                    <div
                        key={item.id}
                        className="box-select-pile-anim-card"
                        style={{
                            width: pose.width,
                            height: pose.height,
                            zIndex: 20 + item.zIndex,
                            transform: `translate(${left}px, ${top}px) scale(${pose.scale})`,
                            transition: flown
                                ? `transform ${timing.movementMs}ms ${PILE_EASE_MOVE} ${moveDelay}ms`
                                : 'none',
                        }}
                    >
                        <div
                            className={`box-select-pile-anim-card__face ${
                                isDark ? 'box-select-pile-anim-card__face--dark' : 'box-select-pile-anim-card__face--light'
                            }`}
                            style={{
                                transform: `rotate(${pose.rotate}deg)`,
                                transition: flown
                                    ? `transform ${timing.rotationMs}ms ${PILE_EASE_ROTATE} ${rotateDelay}ms`
                                    : 'none',
                            }}
                        >
                            <PileCardFace face={item.face} isDark={isDark} />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
