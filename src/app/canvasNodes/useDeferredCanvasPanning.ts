import { startTransition, useEffect, useRef, useState } from 'react';

/**
 * Defer the expensive canvas subtree class change by one frame on both gesture edges.
 *
 * 提交用 startTransition：平移起手这一帧的 commit 会重渲染 App 与全部节点槽
 * （defaultEpoch 含 isCanvasPanningActive），默认优先级会把跟手帧顶掉。
 * 降为可中断的过渡更新后，画布 transform 永远先上屏，重渲染让位。
 */
export function useDeferredCanvasPanning(active: boolean) {
    const [deferred, setDeferred] = useState(false);
    const previous = useRef(active);
    useEffect(() => {
        if (active === previous.current) return;
        previous.current = active;
        const frame = requestAnimationFrame(() => startTransition(() => setDeferred(active)));
        return () => cancelAnimationFrame(frame);
    }, [active]);
    return deferred;
}
