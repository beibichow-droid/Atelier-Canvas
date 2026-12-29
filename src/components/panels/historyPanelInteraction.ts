import { beginCanvasPanelInteraction, subscribeCanvasPanActivity, subscribeCanvasZoomActivity } from '../../utils/canvasDragState';

/** Keep native scroll/drag independent of React renders and canvas pointer classes. */
export function attachHistoryPanelInteraction(container: HTMLElement): () => void {
    // Ref-only canvas pans do not toggle body classes or notify React subscribers.
    let panning = false, zooming = false;
    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    const syncAnimationPause = () => container.toggleAttribute('data-history-gesture-active', panning || zooming || scrollTimer !== undefined);
    const unsubscribePan = subscribeCanvasPanActivity(active => { panning = active; syncAnimationPause(); });
    const unsubscribeZoom = subscribeCanvasZoomActivity(active => { zooming = active; syncAnimationPause(); });
    let release: (() => void) | undefined;
    let dragging = false;
    const finish = () => {
        if (dragging || scrollTimer !== undefined) return;
        release?.();
        release = undefined;
    };
    const onScroll = () => {
        release ??= beginCanvasPanelInteraction();
        const wasScrolling = scrollTimer !== undefined;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
            scrollTimer = undefined;
            syncAnimationPause();
            finish();
        }, 120);
        if (!wasScrolling) syncAnimationPause();
    };
    const onDragStart = (event: Event) => {
        if (event.defaultPrevented) return;
        dragging = true;
        release ??= beginCanvasPanelInteraction();
    };
    const onDragEnd = () => { dragging = false; finish(); };
    const cancel = () => {
        dragging = false;
        clearTimeout(scrollTimer);
        scrollTimer = undefined;
        syncAnimationPause();
        finish();
    };
    container.addEventListener('wheel', onScroll, { passive: true, capture: true });
    container.addEventListener('scroll', onScroll, { passive: true, capture: true });
    container.addEventListener('dragstart', onDragStart);
    window.addEventListener('dragend', onDragEnd, true);
    window.addEventListener('drop', onDragEnd, true);
    window.addEventListener('blur', cancel);
    return () => {
        unsubscribePan();
        unsubscribeZoom();
        cancel();
        container.removeAttribute('data-history-gesture-active');
        container.removeEventListener('wheel', onScroll, true);
        container.removeEventListener('scroll', onScroll, true);
        container.removeEventListener('dragstart', onDragStart);
        window.removeEventListener('dragend', onDragEnd, true);
        window.removeEventListener('drop', onDragEnd, true);
        window.removeEventListener('blur', cancel);
    };
}
