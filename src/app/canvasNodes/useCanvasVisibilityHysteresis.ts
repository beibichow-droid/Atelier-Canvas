import { useEffect, useMemo, useRef, useState } from 'react';
import {
    VISIBILITY_ENTER_MS,
    VISIBILITY_LEAVE_MS,
    decideVisibilityHysteresis,
    reuseIdSet,
    shouldUseVisibilityHysteresis,
} from './canvasVisibilityHysteresis';

/**
 * 把瞬时可见集收成迟滞驻留集，减少节点组件 / 位图 / video 来回创建。
 */
export function useCanvasVisibilityHysteresis(
    rawVisibleIds: ReadonlySet<string>,
    forceIds: ReadonlySet<string>,
    liveNodeIds: ReadonlySet<string>,
    nodeCount: number,
    forceEnable = false,
): ReadonlySet<string> {
    const enabled = forceEnable || shouldUseVisibilityHysteresis(nodeCount);
    const [latched, setLatched] = useState<Set<string>>(() => new Set(rawVisibleIds));
    const latchedRef = useRef(latched);
    latchedRef.current = latched;
    const seenRef = useRef(new Set<string>());
    const timersRef = useRef(new Map<string, { kind: 'enter' | 'leave'; handle: number }>());

    useEffect(() => {
        const clearTimer = (id: string) => {
            const timer = timersRef.current.get(id);
            if (!timer) return;
            window.clearTimeout(timer.handle);
            timersRef.current.delete(id);
        };

        if (!enabled) {
            for (const id of [...timersRef.current.keys()]) clearTimer(id);
            setLatched((prev) => reuseIdSet(prev, new Set(rawVisibleIds)));
            return;
        }

        const next = new Set(latchedRef.current);
        let changed = false;

        for (const id of next) {
            if (liveNodeIds.has(id)) continue;
            next.delete(id);
            seenRef.current.delete(id);
            clearTimer(id);
            changed = true;
        }

        const candidates = new Set<string>();
        rawVisibleIds.forEach((id) => candidates.add(id));
        forceIds.forEach((id) => candidates.add(id));
        next.forEach((id) => candidates.add(id));
        timersRef.current.forEach((_, id) => candidates.add(id));

        const mountNow = (id: string) => {
            seenRef.current.add(id);
            clearTimer(id);
            if (!next.has(id)) {
                next.add(id);
                changed = true;
            }
        };

        for (const id of candidates) {
            if (!liveNodeIds.has(id)) {
                clearTimer(id);
                continue;
            }
            const rawOn = rawVisibleIds.has(id) || forceIds.has(id);
            const decision = decideVisibilityHysteresis({
                rawOn,
                mounted: next.has(id),
                forced: forceIds.has(id),
                seen: seenRef.current.has(id),
                hasTimer: timersRef.current.has(id),
            });
            if (decision === 'mount') mountNow(id);
            else if (decision === 'unmount') {
                next.delete(id);
                clearTimer(id);
                changed = true;
            } else if (decision === 'cancel-timer') {
                seenRef.current.add(id);
                clearTimer(id);
            } else if (decision === 'schedule-enter') {
                timersRef.current.set(id, {
                    kind: 'enter',
                    handle: window.setTimeout(() => {
                        timersRef.current.delete(id);
                        seenRef.current.add(id);
                        setLatched((prev) => {
                            if (prev.has(id) || !liveNodeIds.has(id)) return prev;
                            const copy = new Set(prev);
                            copy.add(id);
                            return copy;
                        });
                    }, VISIBILITY_ENTER_MS),
                });
            } else if (decision === 'schedule-leave') {
                timersRef.current.set(id, {
                    kind: 'leave',
                    handle: window.setTimeout(() => {
                        timersRef.current.delete(id);
                        setLatched((prev) => {
                            if (!prev.has(id)) return prev;
                            const copy = new Set(prev);
                            copy.delete(id);
                            return copy;
                        });
                    }, VISIBILITY_LEAVE_MS),
                });
            }
        }

        if (changed) setLatched((prev) => reuseIdSet(prev, next));
    }, [enabled, rawVisibleIds, forceIds, liveNodeIds]);

    useEffect(() => () => {
        timersRef.current.forEach((timer) => window.clearTimeout(timer.handle));
        timersRef.current.clear();
    }, []);

    // 进视窗跟原始结果同一帧出现。latched 只负责「刚离开的节点再留一会儿」。
    const shownIds = useMemo(() => {
        if (!enabled) return rawVisibleIds;
        for (const id of latched) {
            if (liveNodeIds.has(id) && !rawVisibleIds.has(id)) {
                const next = new Set(rawVisibleIds);
                for (const kept of latched) {
                    if (liveNodeIds.has(kept)) next.add(kept);
                }
                return next;
            }
        }
        return rawVisibleIds;
    }, [enabled, rawVisibleIds, latched, liveNodeIds]);

    return shownIds;
}
