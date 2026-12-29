import { useEffect, useState } from 'react';
import {
    claimCanvasSelectedPlayback,
    isCanvasSelectedPlaybackOwner,
    releaseCanvasSelectedPlayback,
    subscribeCanvasHoverPlayback,
} from '../../utils/canvasHoverPlayback';

/**
 * 选中态视频解码预算：active 时抢占全局唯一选中槽；未抢到则只挂封面。
 * 与悬停槽互斥（见 canvasHoverPlayback）。
 */
export function useCanvasSelectedPlayback(nodeId: string, active: boolean): boolean {
    const [owned, setOwned] = useState(() => active && isCanvasSelectedPlaybackOwner(nodeId));

    useEffect(() => {
        if (!active || !nodeId) {
            releaseCanvasSelectedPlayback(nodeId);
            setOwned(false);
            return;
        }
        claimCanvasSelectedPlayback(nodeId);
        setOwned(isCanvasSelectedPlaybackOwner(nodeId));
        const unsub = subscribeCanvasHoverPlayback((_hover, _suppressed, selectedId) => {
            setOwned(selectedId === nodeId);
        });
        return () => {
            unsub();
            releaseCanvasSelectedPlayback(nodeId);
        };
    }, [active, nodeId]);

    return owned;
}
