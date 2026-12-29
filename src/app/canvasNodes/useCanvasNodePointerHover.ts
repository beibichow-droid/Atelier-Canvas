import { useEffect, useState } from 'react';
import { subscribeCanvasVideoNodePointerHover } from './canvasNodePointerHover';

/** 指针是否在该画布节点上（含穿过中间空窗）。 */
export function useCanvasNodePointerHover(nodeId: string, enabled: boolean): boolean {
    const [active, setActive] = useState(false);
    useEffect(() => {
        if (!enabled || !nodeId) {
            setActive(false);
            return undefined;
        }
        return subscribeCanvasVideoNodePointerHover((id) => {
            setActive(id === nodeId);
        });
    }, [enabled, nodeId]);
    return enabled && active;
}
