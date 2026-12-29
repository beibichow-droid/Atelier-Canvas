import type { MouseEvent } from 'react';
type Event = MouseEvent<HTMLDivElement>;
type Gesture = { isActive: () => boolean; finish: (event: Event['nativeEvent']) => void };
type TextGesture = { isCreating: () => boolean; finish: (point: { x: number; y: number }, commit: boolean) => void };
type Gestures = { selection: Gesture; doodle: Gesture; text: TextGesture };

export function routeCanvasToolPointerMove(e: Event, p: Gestures & {
    wireConnecting: boolean; panning: () => boolean; panPending: () => boolean; viewInteracting: () => boolean;
    nodeResizing?: () => boolean;
    isPanning: boolean; isSelecting: () => boolean; erasing: boolean;
    setEraserHud: (point: { x: number; y: number }) => void; fallback: (event: Event) => void;
}) {
    // Connecting bypasses the pan guard; marquee must work even before its window listener attaches.
    // Node resize calls beginCanvasInteracting, which would otherwise swallow the move that changes size.
    if (!p.wireConnecting && !p.nodeResizing?.() && (p.panning() || p.isPanning || p.panPending() || (p.viewInteracting() && !p.isSelecting()))) return;
    if (p.erasing) p.setEraserHud({ x: e.clientX, y: e.clientY });
    // Window listeners own tool samples. Do not duplicate document or DOM updates here.
    if (p.selection.isActive() || p.doodle.isActive() || p.text.isCreating()) return;
    p.fallback(e);
}
export function routeCanvasToolPointerUp(e: Event, p: Gestures & { fallback: (event: Event) => void }) {
    if (p.selection.isActive()) p.selection.finish(e.nativeEvent);
    else if (p.doodle.isActive()) p.doodle.finish(e.nativeEvent);
    else if (p.text.isCreating()) p.text.finish({ x: e.clientX, y: e.clientY }, true);
    else { p.fallback(e); return; }
    e.preventDefault(); e.stopPropagation();
}
