import type { MouseEvent } from 'react';
type Event = MouseEvent<HTMLDivElement>;
type Point = { x: number; y: number };
export function routeCanvasIdlePointerMove(event: Event, p: {
    windowDragging: () => boolean; panning: () => boolean; panPending: () => boolean;
    move: (event: Event) => void; hotInteraction: () => boolean;
    client: { current: Point | null }; world: { current: Point | null }; candidateEnabled: boolean;
    toWorld: (x: number, y: number) => Point | null; syncCandidate: () => void;
}) {
    if (p.windowDragging() || p.panning() || p.panPending()) return;
    p.move(event);
    if (p.hotInteraction()) return;
    if (event.clientX == null || event.clientY == null) return;
    p.client.current = { x: event.clientX, y: event.clientY };
    // Only an active Shift multi-connect candidate may cause a layout-reading coordinate conversion.
    if (!p.candidateEnabled) return;
    const world = p.toWorld(event.clientX, event.clientY);
    if (world) { p.world.current = { x: world.x, y: world.y }; p.syncCandidate(); }
}
