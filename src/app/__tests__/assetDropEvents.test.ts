import { describe, expect, it, vi } from 'vitest';
vi.mock('../../utils/canvasRenderScale', () => ({ canvasPointerEventToWorld: (x: number, y: number, view: any) => ({ x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom }) }));
vi.mock('../../utils/boxSelectDragChrome', () => ({ resolveNodeWorldPosition: (_id: string, fallback: any) => fallback }));
import { attachAssetDropEvents } from '../assetDrop/assetDropEvents';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
function setup() {
    const listeners = new Map<string, Function>(), document = createGenerationDocumentSession(); document.commit('A', false);
    const canvas = { addEventListener: vi.fn((name, fn) => listeners.set(name, fn)), removeEventListener: vi.fn((name) => listeners.delete(name)) };
    const r = { document, viewRef: { current: { x: 100, y: 50, zoom: 2 } }, nodesRef: { current: [] as any[] }, reconcileViewport: vi.fn(), endInteraction: vi.fn() };
    const runtime = { insert: vi.fn() }, detach = attachAssetDropEvents(canvas as any, () => r as any, runtime as any);
    const event = (data: unknown, target: any = null) => ({
        target, clientX: 500, clientY: 450, dataTransfer: { getData: () => typeof data === 'string' ? data : JSON.stringify(data), types: ['application/json'], dropEffect: '' },
        preventDefault: vi.fn(), stopPropagation: vi.fn(),
    });
    return { r, canvas, runtime, detach, event, fire: (name: string, e: any) => listeners.get(name)!(e), listeners };
}
const history = { type: 'history-item', item: { id: 'h', type: 'image', url: 'image' } };
describe('asset drop browser event ownership', () => {
    it('ignores unsupported payloads and RH upload zones without ending another interaction', () => {
        const s = setup(); const unknown = s.event('{bad'); s.fire('drop', unknown);
        const rh = s.event(history, { closest: (selector: string) => selector === '[data-rh-upload-zone]' ? {} : null }); s.fire('drop', rh);
        expect(unknown.preventDefault).not.toHaveBeenCalled(); expect(rh.stopPropagation).not.toHaveBeenCalled();
        expect(s.r.endInteraction).not.toHaveBeenCalled(); expect(s.r.reconcileViewport).not.toHaveBeenCalled(); expect(s.runtime.insert).not.toHaveBeenCalled();
    });
    it('lets history reach storyboard React handlers instead of stopping it at canvas capture', () => {
        const s = setup(); s.r.nodesRef.current = [{ id: 'story', type: 'storyboard-node', x: 150, y: 150, width: 200, height: 200 }];
        const event = s.event(history); s.fire('drop', event);
        expect(event.preventDefault).not.toHaveBeenCalled(); expect(event.stopPropagation).not.toHaveBeenCalled(); expect(s.runtime.insert).not.toHaveBeenCalled();
    });
    it('uses current refs without rebinding listeners and claims only canvas-owned drops', () => {
        const s = setup(); s.r.viewRef.current = { x: 100, y: 50, zoom: 4 };
        const event = s.event(history); s.fire('drop', event);
        expect(s.runtime.insert).toHaveBeenCalledWith(history, { x: 100, y: 100 });
        expect(event.preventDefault).toHaveBeenCalledOnce(); expect(event.stopPropagation).toHaveBeenCalledOnce();
        expect(s.r.endInteraction).not.toHaveBeenCalled(); // The runtime owns the single gesture cleanup.
        expect(s.canvas.addEventListener).toHaveBeenCalledTimes(2);
    });
    it('cannot cross projects when viewport reconciliation changes documents synchronously', () => {
        const s = setup(); s.r.reconcileViewport.mockImplementation(() => s.r.document.replace('B', false));
        s.fire('drop', s.event(history)); expect(s.runtime.insert).not.toHaveBeenCalled();
    });
    it('advertises copy for internal dragover, leaves files alone, and removes both capture listeners', () => {
        const s = setup(), internal = s.event(history); s.fire('dragover', internal);
        expect(internal.dataTransfer.dropEffect).toBe('copy'); expect(internal.preventDefault).toHaveBeenCalledOnce();
        const file = s.event(''); file.dataTransfer.types = ['Files']; s.fire('dragover', file); expect(file.preventDefault).not.toHaveBeenCalled();
        expect(s.canvas.addEventListener).toHaveBeenCalledWith('drop', expect.any(Function), true);
        s.detach(); expect(s.listeners.size).toBe(0); expect(s.canvas.removeEventListener).toHaveBeenCalledWith('drop', expect.any(Function), true);
    });
});
