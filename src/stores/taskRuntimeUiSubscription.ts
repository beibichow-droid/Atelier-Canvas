import { awaitCanvasViewportGestureIdle, isCanvasBackgroundWorkPaused } from '../utils/canvasDragState';

/** Only defer React notifications; task snapshots and completion events stay current. */
export function subscribeRuntimeTaskUi(
  subscribe: (listener: () => void) => () => void,
  listener: () => void,
): () => void {
  let active = true;
  let pending = false;
  const notifyAfterGesture = async (): Promise<void> => {
    do {
      await awaitCanvasViewportGestureIdle();
    } while (active && isCanvasBackgroundWorkPaused());
    pending = false;
    if (active) listener();
  };
  const unsubscribe = subscribe(() => {
    if (pending) return;
    if (!isCanvasBackgroundWorkPaused()) {
      listener();
      return;
    }
    pending = true;
    void notifyAfterGesture();
  });
  return () => {
    active = false;
    unsubscribe();
  };
}
