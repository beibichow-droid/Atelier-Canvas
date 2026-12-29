import { isCanvasViewInteracting, subscribeCanvasViewInteracting } from './canvasDragState';

let pressedNodeId: string | null = null;
let clearPress: (() => void) | null = null;

/** 只记按压，不发布 React 状态；选区与描边仍在按下时立即更新。 */
export function markCanvasNodePressed(nodeId: string): void {
    clearPress?.();
    pressedNodeId = nodeId;
    const release = () => {
        pressedNodeId = null;
        for (const event of ['pointerup', 'mouseup', 'pointercancel', 'blur']) {
            window.removeEventListener(event, release, true);
        }
        clearPress = null;
    };
    clearPress = release;
    for (const event of ['pointerup', 'mouseup', 'pointercancel', 'blur']) {
        window.addEventListener(event, release, true);
    }
}

/** 未挂载的完整编辑器等松手再进入下一帧，避免与起手拖动争用主线程。 */
export function scheduleCanvasNodeEditorMount(nodeId: string, mount: () => void): () => void {
    let frame = 0;
    let done = false;
    const schedule = () => {
        if (done || frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (done || pressedNodeId === nodeId || isCanvasViewInteracting()) return;
            done = true;
            mount();
        });
    };
    const unsubscribe = subscribeCanvasViewInteracting((active) => { if (!active) schedule(); });
    for (const event of ['pointerup', 'mouseup', 'pointercancel', 'blur']) window.addEventListener(event, schedule);
    // 已松手 / 非指针选中（键盘、开提示词）：立刻排到下一帧。
    // 仍按压则 rAF 内跳过，等 pointerup；避免 effect 晚于松手时永远不挂载。
    schedule();
    return () => {
        done = true;
        if (frame) cancelAnimationFrame(frame);
        unsubscribe();
        for (const event of ['pointerup', 'mouseup', 'pointercancel', 'blur']) window.removeEventListener(event, schedule);
    };
}
