import { expect, it, vi } from 'vitest';
import type { MouseEvent } from 'react';
import { routeCanvasIdlePointerMove } from './canvasIdlePointerMove';
function fixture() {
    const event = { clientX: 10, clientY: 20 } as MouseEvent<HTMLDivElement>;
    const ports = { windowDragging: vi.fn(() => false), panning: vi.fn(() => false), panPending: vi.fn(() => false),
        move: vi.fn(), hotInteraction: vi.fn(() => false), client: { current: { x: 0, y: 0 } }, world: { current: { x: 0, y: 0 } },
        candidateEnabled: false, toWorld: vi.fn<(x: number, y: number) => { x: number; y: number } | null>(() => ({ x: 100, y: 200 })), syncCandidate: vi.fn() };
    return { event, ports };
}
it.each(['windowDragging', 'panning', 'panPending'] as const)('%s bypasses duplicate work', field => {
    const f = fixture(); f.ports[field].mockReturnValue(true); routeCanvasIdlePointerMove(f.event, f.ports);
    expect(f.ports.move).not.toHaveBeenCalled(); expect(f.ports.toWorld).not.toHaveBeenCalled();
});
it('ordinary idle moves record client position without layout reads or candidate sync', () => {
    const f = fixture(); for (let i = 0; i < 100; i++) routeCanvasIdlePointerMove(f.event, f.ports);
    expect(f.ports.move).toHaveBeenCalledTimes(100); expect(f.ports.toWorld).not.toHaveBeenCalled();
    expect(f.ports.client.current).toEqual({ x: 10, y: 20 }); expect(f.ports.syncCandidate).not.toHaveBeenCalled();
});
it('hot interaction is tested after primary handling and suppresses extra coordinate work', () => {
    const f = fixture(); f.ports.move.mockImplementation(() => f.ports.hotInteraction.mockReturnValue(true)); f.ports.candidateEnabled = true;
    routeCanvasIdlePointerMove(f.event, f.ports); expect(f.ports.toWorld).not.toHaveBeenCalled(); expect(f.ports.client.current).toEqual({ x: 0, y: 0 });
});
it('active Shift candidate updates world position before synchronization', () => {
    const f = fixture(); f.ports.candidateEnabled = true;
    f.ports.syncCandidate.mockImplementation(() => expect(f.ports.world.current).toEqual({ x: 100, y: 200 }));
    routeCanvasIdlePointerMove(f.event, f.ports); expect(f.ports.toWorld).toHaveBeenCalledWith(10, 20); expect(f.ports.syncCandidate).toHaveBeenCalledOnce();
});
it('failed coordinate conversion leaves world state and candidate untouched', () => {
    const f = fixture(); f.ports.candidateEnabled = true; f.ports.toWorld.mockReturnValue(null);
    routeCanvasIdlePointerMove(f.event, f.ports); expect(f.ports.world.current).toEqual({ x: 0, y: 0 }); expect(f.ports.syncCandidate).not.toHaveBeenCalled();
});
