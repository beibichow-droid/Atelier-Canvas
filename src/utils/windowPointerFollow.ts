/** 指针跟手：同时听 pointer 与 mouse，避免触屏只有 pointer 事件、鼠标兼容层 buttons=0。 */
export type WindowPointEvent = Pick<MouseEvent, 'clientX' | 'clientY'>;

export function addWindowPointerFollow(
    onMove: (e: WindowPointEvent) => void,
    onUp: (e: WindowPointEvent, raw: Event) => void,
    options?: { capture?: boolean },
): () => void {
    const capture = options?.capture ?? false;
    const move = (e: Event) => onMove(e as PointerEvent);
    const up = (e: Event) => onUp(e as PointerEvent, e);
    window.addEventListener('pointermove', move, capture);
    window.addEventListener('pointerup', up, capture);
    window.addEventListener('pointercancel', up, capture);
    window.addEventListener('mousemove', move, capture);
    window.addEventListener('mouseup', up, capture);
    return () => {
        window.removeEventListener('pointermove', move, capture);
        window.removeEventListener('pointerup', up, capture);
        window.removeEventListener('pointercancel', up, capture);
        window.removeEventListener('mousemove', move, capture);
        window.removeEventListener('mouseup', up, capture);
    };
}
