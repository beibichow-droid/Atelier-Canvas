import { expect, it, vi } from 'vitest';
import { toCanvasMinimapHost } from './toCanvasMinimapHostBindings';

it('keeps minimap on viewRef/worldRef and document subscribe, not world chrome', () => {
    const view = { x: 1, y: 2, zoom: 1 };
    const document = { subscribe: vi.fn() } as never;
    const host = toCanvasMinimapHost({
        canvasRef: { current: null },
        worldRef: { current: null },
        viewRef: { current: view },
        setView: vi.fn(),
        document,
    });
    expect(host.viewRef.current).toBe(view);
    expect(host.document).toBe(document);
    expect('onGroupSelect' in host).toBe(false);
    expect('isCanvasPanningActive' in host).toBe(false);
    expect('generate' in host).toBe(false);
    expect('handleMinimapDock' in host).toBe(false);
});
