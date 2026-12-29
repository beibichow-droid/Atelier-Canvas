import { useEffect, useState } from 'react';
import { isCanvasViewInteracting, subscribeCanvasViewInteracting } from '../utils/canvasDragState';

/** 画布交互期（平移/缩放/节点拖动）暂停 lazy 解码，交互结束自动恢复 */
export function useCanvasLazyLoadPaused(): boolean {
    const [paused, setPaused] = useState(() => isCanvasViewInteracting());

    useEffect(() => subscribeCanvasViewInteracting(setPaused), []);

    return paused;
}
