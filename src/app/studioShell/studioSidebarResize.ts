import { clampStudioSidebarWidth, getStudioSidebarWidth, setStudioSidebarWidth } from './studioShellStore';

/** Preview at most once per frame; persist and notify React only when the drag ends. */
export function startStudioSidebarResize(startX: number, pointerId: number): () => void {
    const root = document.documentElement;
    const slot = document.querySelector<HTMLElement>('.studio-sidebar-slot');
    if (!slot) return () => {};
    const dock = document.querySelector<HTMLElement>('[data-canvas-bottom-left-dock]');
    const startWidth = getStudioSidebarWidth();
    let width = startWidth;
    let paintedWidth = startWidth;
    let frame = 0;
    let finished = false;
    root.dataset.studioSidebarResizing = 'true';

    const paint = () => {
        frame = 0;
        if (paintedWidth === width) return;
        // Keep the inherited preview variable out of the canvas/transcript subtree.
        slot.style.setProperty('--studio-sidebar-w', `${width}px`);
        dock?.style.setProperty('--studio-frame-left', `${width + 6}px`);
        paintedWidth = width;
    };
    const onMove = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        width = clampStudioSidebarWidth(startWidth + event.clientX - startX);
        if (!frame) frame = requestAnimationFrame(paint);
    };
    const finish = () => {
        if (finished) return;
        finished = true;
        if (frame) cancelAnimationFrame(frame);
        paint();
        setStudioSidebarWidth(width);
        slot.style.removeProperty('--studio-sidebar-w');
        dock?.style.removeProperty('--studio-frame-left');
        delete root.dataset.studioSidebarResizing;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        window.removeEventListener('blur', finish);
    };
    const onEnd = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        if (event.type === 'pointerup') {
            width = clampStudioSidebarWidth(startWidth + event.clientX - startX);
        }
        finish();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', finish);
    return finish;
}
