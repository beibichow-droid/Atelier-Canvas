import { useEffect, useReducer, useRef } from 'react';
import { isCanvasGestureReleaseQuiet, scheduleCanvasMediaUpdate } from './canvasDragState';

/**
 * 返回本帧是否仍显示轻壳。
 * 保留远景轻壳；松手后首次进屏的媒体也先挂轻壳。
 * 节点升级和缩略图换档共用松手静默窗口及每帧恢复预算。
 */
export function useStaggeredStubRelease(nodeId: string, wantStub: boolean, canDeferUpgrade: boolean): boolean {
    const shownStubRef = useRef<boolean | null>(null);
    const [, update] = useReducer((version: number) => version + 1, 0);
    if (shownStubRef.current === null) {
        shownStubRef.current = canDeferUpgrade && isCanvasGestureReleaseQuiet();
    }
    if (wantStub) shownStubRef.current = true;
    else if (!canDeferUpgrade) shownStubRef.current = false;
    const holdStub = !wantStub && shownStubRef.current;

    useEffect(() => {
        if (!holdStub) return;
        return scheduleCanvasMediaUpdate(() => {
            shownStubRef.current = false;
            update();
        });
    }, [nodeId, holdStub]);

    return wantStub || holdStub;
}
