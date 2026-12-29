import {
    awaitCanvasViewportGestureIdle,
    deferCanvasReactUpdateUntilIdle,
    isCanvasViewInteracting,
} from '../../utils/canvasDragState';

/** 框选批量下载的进度条可以等松手；拖画布时不能打穿 App 提交。 */
export function publishDownloadCanvasProgress(apply: () => void): void {
    if (isCanvasViewInteracting()) {
        deferCanvasReactUpdateUntilIdle(apply);
        return;
    }
    apply();
}

/** 下一张原图/解码上场前，把主线程让给平移 transform。 */
export function waitForDownloadCanvasGestureIdle(): Promise<void> {
    return awaitCanvasViewportGestureIdle();
}
