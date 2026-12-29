import { useEffect, useRef, useState } from 'react';
import { VISIBILITY_LEAVE_MS, decideHoldAfterLeave } from './canvasVisibilityHysteresis';

/**
 * 已有悬停播视频：移出后按 qiaodomayi 离开迟滞再卸解码器，换源 / 卸节点立刻关。
 */
export function useHoldAfterLeave(active: boolean, resetKey = ''): boolean {
    const [held, setHeld] = useState(active);
    const resetRef = useRef(resetKey);

    useEffect(() => {
        const reset = resetRef.current !== resetKey;
        resetRef.current = resetKey;
        const decision = decideHoldAfterLeave({ active, held, reset });
        if (decision === 'on') {
            setHeld(true);
            return undefined;
        }
        if (decision === 'off') {
            setHeld(false);
            return undefined;
        }
        if (decision === 'schedule-off') {
            const timer = window.setTimeout(() => setHeld(false), VISIBILITY_LEAVE_MS);
            return () => window.clearTimeout(timer);
        }
        return undefined;
    }, [active, held, resetKey]);

    return active || held;
}
