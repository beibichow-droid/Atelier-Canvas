import type { SelectionDragSession } from './selectionDragSession';

/** Listeners belong to an active gesture, not the App render cycle. */
export function attachSelectionDragInput(session: SelectionDragSession, target: Window = window) {
    let pointerType = 'mouse';
    const onMouseMove = (event: MouseEvent) => {
        if (pointerType !== 'mouse') return;
        if ((event.buttons & 1) === 0) session.finish(true, { x: event.clientX, y: event.clientY });
        else session.move({ x: event.clientX, y: event.clientY });
    };
    const onPointerMove = (event: PointerEvent) => {
        pointerType = event.pointerType || 'mouse';
        if ((event.buttons & 1) === 0) {
            if (pointerType !== 'mouse') session.finish(true, { x: event.clientX, y: event.clientY });
        } else session.move({ x: event.clientX, y: event.clientY });
    };
    const onUp = (event: MouseEvent) => session.finish(true, { x: event.clientX, y: event.clientY });
    // pointercancel/blur do not reliably contain a last client point; use the latest move.
    const onInterrupted = () => session.finish(true);
    target.addEventListener('mousemove', onMouseMove);
    target.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
    target.addEventListener('mouseup', onUp, true);
    target.addEventListener('pointerup', onUp, true);
    target.addEventListener('pointercancel', onInterrupted, true);
    target.addEventListener('blur', onInterrupted);
    return () => {
        target.removeEventListener('mousemove', onMouseMove);
        target.removeEventListener('pointermove', onPointerMove, true);
        target.removeEventListener('mouseup', onUp, true);
        target.removeEventListener('pointerup', onUp, true);
        target.removeEventListener('pointercancel', onInterrupted, true);
        target.removeEventListener('blur', onInterrupted);
    };
}
