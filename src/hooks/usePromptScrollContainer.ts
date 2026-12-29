import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject, type TransitionEvent } from 'react';
import { flushSync } from 'react-dom';
import { syncPromptTextareaAutoHeight } from '../utils/promptTextareaAutoHeight';
import {
    PROMPT_INNER_SCROLL_CLASS,
    PROMPT_WRAPPER_COLLAPSED_CLASS,
    PROMPT_WRAPPER_EXPANDED_CLASS,
} from '../utils/promptScrollShellClasses';
import { useIsCanvasViewInteracting } from './useIsCanvasViewInteracting';

const PROMPT_SCROLL_HEIGHT_TRANSITION =
    'height 300ms cubic-bezier(0.4, 0, 0.2, 1), min-height 300ms cubic-bezier(0.4, 0, 0.2, 1), max-height 300ms cubic-bezier(0.4, 0, 0.2, 1)';

export type UsePromptScrollContainerOptions = {
    textareaRef: RefObject<HTMLTextAreaElement | null>;
    value: string;
    expanded: boolean;
    collapsedHeightPx?: number;
    expandedMinPx?: number;
    expandedMaxVh?: number;
    resizeReservePx?: number;
    remeasureKey?: unknown;
};

export function usePromptScrollContainer({
    textareaRef,
    value,
    expanded,
    collapsedHeightPx = 120,
    expandedMinPx = 200,
    expandedMaxVh = 0.5,
    resizeReservePx = 96,
    remeasureKey,
}: UsePromptScrollContainerOptions) {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const [isOverflowing, setIsOverflowing] = useState(false);
    const [expandedMaxPx, setExpandedMaxPx] = useState(360);
    const isCanvasViewInteracting = useIsCanvasViewInteracting();
    const [shellHeightTransition, setShellHeightTransition] = useState<'none' | string>('none');

    const wrapperClass = expanded ? PROMPT_WRAPPER_EXPANDED_CLASS : PROMPT_WRAPPER_COLLAPSED_CLASS;
    const innerShellClass = PROMPT_INNER_SCROLL_CLASS;

    /** 点击放大/收起前调用：先 commit transition，再改 expanded，避免高度闪现 */
    const armHeightTransition = useCallback(() => {
        if (isCanvasViewInteracting) {
            setShellHeightTransition('none');
            return;
        }
        flushSync(() => {
            setShellHeightTransition(PROMPT_SCROLL_HEIGHT_TRANSITION);
        });
    }, [isCanvasViewInteracting]);

    useEffect(() => {
        if (isCanvasViewInteracting) setShellHeightTransition('none');
    }, [isCanvasViewInteracting]);

    const measureExpandedMaxHeight = useCallback(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || 720;
        const available = vh - rect.top - resizeReservePx;
        setExpandedMaxPx(
            Math.min(
                Math.floor(vh * expandedMaxVh),
                Math.max(expandedMinPx, Math.floor(available)),
            ),
        );
    }, [expandedMinPx, expandedMaxVh, resizeReservePx]);

    useLayoutEffect(() => {
        const outer = scrollContainerRef.current;
        const ta = textareaRef.current;
        if (!outer || !ta) return;

        const checkOverflow = () => {
            syncPromptTextareaAutoHeight(ta, outer);
            const h = outer.clientHeight;
            if (!Number.isFinite(h) || h <= 1) {
                setIsOverflowing(false);
                return;
            }
            setIsOverflowing(outer.scrollHeight > h + 2);
        };

        checkOverflow();
        const raf1 = window.requestAnimationFrame(() => checkOverflow());
        const t2 = window.setTimeout(() => checkOverflow(), 32);

        const observer =
            typeof ResizeObserver !== 'undefined'
                ? new ResizeObserver(() => {
                      window.requestAnimationFrame(() => checkOverflow());
                  })
                : null;
        if (observer) {
            observer.observe(ta);
            observer.observe(outer);
        }

        const handleInput = () => {
            window.requestAnimationFrame(() => checkOverflow());
        };
        ta.addEventListener('input', handleInput);

        return () => {
            window.cancelAnimationFrame(raf1);
            window.clearTimeout(t2);
            if (observer) observer.disconnect();
            ta.removeEventListener('input', handleInput);
        };
    }, [expanded, textareaRef, remeasureKey]);

    useLayoutEffect(() => {
        if (!expanded) return;
        if (isCanvasViewInteracting) return;
        measureExpandedMaxHeight();
        const onResize = () => measureExpandedMaxHeight();
        window.addEventListener('resize', onResize);
        const raf = window.requestAnimationFrame(() => measureExpandedMaxHeight());
        return () => {
            window.removeEventListener('resize', onResize);
            window.cancelAnimationFrame(raf);
        };
    }, [expanded, measureExpandedMaxHeight, isCanvasViewInteracting]);

    useEffect(() => {
        const el = scrollContainerRef.current;
        if (!el) return;

        const handleWheel = (e: WheelEvent) => {
            e.stopPropagation();
            e.preventDefault();
            const maxScroll = el.scrollHeight - el.clientHeight;
            if (maxScroll > 0) {
                el.scrollTop = Math.max(0, Math.min(maxScroll, el.scrollTop + e.deltaY));
            }
        };

        el.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        return () => {
            el.removeEventListener('wheel', handleWheel, { capture: true });
        };
    }, [remeasureKey, expanded]);

    const wrapperStyle: CSSProperties = {
        overscrollBehavior: 'contain',
        transition: shellHeightTransition,
        ...(expanded
            ? {
                  height: expandedMaxPx,
                  minHeight: expandedMinPx,
                  maxHeight: expandedMaxPx,
              }
            : {
                  height: collapsedHeightPx,
                  minHeight: collapsedHeightPx,
                  maxHeight: collapsedHeightPx,
              }),
    };

    const onShellTransitionEnd = useCallback((e: TransitionEvent<HTMLElement>) => {
        if (
            e.propertyName !== 'height' &&
            e.propertyName !== 'min-height' &&
            e.propertyName !== 'max-height'
        ) {
            return;
        }
        setShellHeightTransition('none');
    }, []);

    return {
        scrollContainerRef,
        wrapperClass,
        wrapperStyle,
        onShellTransitionEnd,
        armHeightTransition,
        innerShellClass,
        isOverflowing,
        showExpandControl: isOverflowing || expanded,
        textareaScrollClass: 'overflow-x-hidden overflow-y-hidden',
        measureExpandedMaxHeight,
    };
}
