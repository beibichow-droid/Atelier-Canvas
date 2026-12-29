import { useEffect, useRef, useState } from 'react';
import {
    CANVAS_HOVER_PLAYBACK_DWELL_MS,
    claimCanvasHoverPlayback,
    isCanvasHoverPlaybackOwner,
    isCanvasHoverPlaybackSuppressed,
    releaseCanvasHoverPlayback,
    subscribeCanvasHoverPlayback,
} from '../../utils/canvasHoverPlayback';

/**
 * 悬停播放与播放器挂载分开：交互时暂停，但保留已挂的播放器和当前帧。
 */
export function useCanvasHoverPlayback(
    nodeId: string,
    active: boolean,
    dwellMs = CANVAS_HOVER_PLAYBACK_DWELL_MS,
): { mounted: boolean; playing: boolean } {
    const [state, setState] = useState({ mounted: false, playing: false });
    const stateRef = useRef(state);

    useEffect(() => {
        // 从未悬停的轻壳不订阅每次手势，避免多节点起手逐一排 React 更新。
        if (!active && !stateRef.current.mounted) return;
        let timer = 0;
        let stopped = false;
        let claimed = false;
        const publish = (playing: boolean, retain = false) => {
            const prev = stateRef.current;
            const mounted = playing || (retain && prev.mounted);
            if (prev.mounted === mounted && prev.playing === playing) return;
            stateRef.current = { mounted, playing };
            setState(stateRef.current);
        };
        const cancelTimer = () => {
            if (timer) window.clearTimeout(timer);
            timer = 0;
        };
        const arm = () => {
            if (stopped || !active || !nodeId || isCanvasHoverPlaybackSuppressed()) return;
            if (isCanvasHoverPlaybackOwner(nodeId)) {
                claimed = true;
                publish(true);
                return;
            }
            cancelTimer();
            timer = window.setTimeout(() => {
                timer = 0;
                if (stopped || isCanvasHoverPlaybackSuppressed()) return;
                claimed = claimCanvasHoverPlayback(nodeId);
                publish(isCanvasHoverPlaybackOwner(nodeId));
            }, dwellMs);
        };

        const unsubscribe = subscribeCanvasHoverPlayback((owner, nextSuppressed) => {
            if (stopped) return;
            if (nextSuppressed) {
                cancelTimer();
                publish(false, true);
                return;
            }
            if (!active || !nodeId) {
                cancelTimer();
                publish(false);
                return;
            }
            if (owner === nodeId) {
                cancelTimer();
                claimed = true;
                publish(true);
                return;
            }
            // 松手后等待悬停停顿，期间也不卸旧播放器。
            publish(false, !owner);
            if (!owner) arm();
        });

        return () => {
            stopped = true;
            cancelTimer();
            unsubscribe();
            if (claimed) releaseCanvasHoverPlayback(nodeId);
        };
    }, [active, nodeId, dwellMs]);

    return state;
}
