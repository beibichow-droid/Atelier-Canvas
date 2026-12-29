import { expect, it, vi } from 'vitest';
import type { MouseEvent } from 'react';
import { routeCanvasToolPointerMove, routeCanvasToolPointerUp } from './canvasToolPointerContinuation';
function fixture() {
    const event = { clientX: 12, clientY: 23, nativeEvent: {}, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as MouseEvent<HTMLDivElement>;
    const ports = { selection: { isActive: vi.fn(() => false), finish: vi.fn() }, doodle: { isActive: vi.fn(() => false), finish: vi.fn() },
        text: { isCreating: vi.fn(() => false), finish: vi.fn() }, fallback: vi.fn(), wireConnecting: false, panning: vi.fn(() => false),
        isPanning: false, panPending: vi.fn(() => false), viewInteracting: vi.fn(() => false), isSelecting: vi.fn(() => false), erasing: true, setEraserHud: vi.fn() };
    return { event, ports };
}
it.each(['panning', 'panPending', 'viewInteracting'] as const)('%s bypasses HUD and fallback while not connecting', mode => {
    const f = fixture(); f.ports[mode].mockReturnValue(true); routeCanvasToolPointerMove(f.event, f.ports);
    expect(f.ports.fallback).not.toHaveBeenCalled(); expect(f.ports.setEraserHud).not.toHaveBeenCalled();
});
it('wire connection bypasses pan guard without reading pan state', () => {
    const f = fixture(); f.ports.wireConnecting = true; f.ports.isPanning = true; routeCanvasToolPointerMove(f.event, f.ports);
    expect(f.ports.panning).not.toHaveBeenCalled(); expect(f.ports.fallback).toHaveBeenCalledOnce(); expect(f.ports.setEraserHud).toHaveBeenCalledWith({ x: 12, y: 23 });
});
it('node resize still receives moves after interacting begins', () => {
    const f = fixture(); f.ports.viewInteracting.mockReturnValue(true); f.ports.nodeResizing = () => true;
    routeCanvasToolPointerMove(f.event, f.ports); expect(f.ports.fallback).toHaveBeenCalledOnce();
});
it('marquee can update while interacting before its window listener mounts', () => {
    const f = fixture(); f.ports.viewInteracting.mockReturnValue(true); f.ports.isSelecting.mockReturnValue(true);
    routeCanvasToolPointerMove(f.event, f.ports); expect(f.ports.fallback).toHaveBeenCalledOnce();
});
it.each(['selection', 'doodle', 'text'] as const)('active %s is window-owned: only HUD may update', key => {
    const f = fixture(); if (key === 'text') f.ports.text.isCreating.mockReturnValue(true); else f.ports[key].isActive.mockReturnValue(true);
    routeCanvasToolPointerMove(f.event, f.ports); expect(f.ports.fallback).not.toHaveBeenCalled(); expect(f.ports.setEraserHud).toHaveBeenCalledOnce();
});
it.each(['selection', 'doodle', 'text'] as const)('mouseup finishes %s exactly once and consumes the event', key => {
    const f = fixture(); if (key === 'text') f.ports.text.isCreating.mockReturnValue(true); else f.ports[key].isActive.mockReturnValue(true);
    routeCanvasToolPointerUp(f.event, f.ports);
    expect(f.ports[key].finish).toHaveBeenCalledOnce(); expect(f.ports.fallback).not.toHaveBeenCalled(); expect(f.event.preventDefault).toHaveBeenCalledOnce();
    expect(f.event.stopPropagation).toHaveBeenCalledOnce();
    if (key === 'text') expect(f.ports.text.finish).toHaveBeenCalledWith({ x: 12, y: 23 }, true);
    else expect(f.ports[key].finish).toHaveBeenCalledWith(f.event.nativeEvent);
});
it('selection wins over other tools; idle mouseup preserves ordinary canvas fallback', () => {
    const f = fixture(); f.ports.selection.isActive.mockReturnValue(true); f.ports.doodle.isActive.mockReturnValue(true);
    routeCanvasToolPointerUp(f.event, f.ports); expect(f.ports.selection.finish).toHaveBeenCalledOnce(); expect(f.ports.doodle.finish).not.toHaveBeenCalled();
    const idle = fixture(); routeCanvasToolPointerUp(idle.event, idle.ports); expect(idle.ports.fallback).toHaveBeenCalledWith(idle.event); expect(idle.event.preventDefault).not.toHaveBeenCalled();
});
