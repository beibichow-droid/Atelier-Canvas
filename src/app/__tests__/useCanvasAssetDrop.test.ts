import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import type { AssetDropBindings } from '../assetDrop/assetDropTypes';
const host = vi.hoisted(() => ({ slots: [] as any[], cursor: 0, attach: vi.fn(), detach: vi.fn(), read: null as any,
    runtime: { activate: vi.fn(), cancel: vi.fn(), dispose: vi.fn(), insert: vi.fn(async () => true) } }));
vi.mock('react', () => ({
    useRef: (current: unknown) => { const index = host.cursor++; return host.slots[index] ??= { current }; },
    useCallback: (fn: unknown) => fn,
    useLayoutEffect: (effect: () => void | (() => void), deps?: unknown[]) => {
        const index = host.cursor++, previous = host.slots[index];
        if (!previous || !deps || deps.some((value, i) => value !== previous.deps?.[i])) {
            previous?.cleanup?.(); host.slots[index] = { deps, cleanup: effect() };
        }
    },
}));
vi.mock('../assetDrop/assetDropRuntime', () => ({ createAssetDropRuntime: (read: unknown) => { host.read = read; return host.runtime; } }));
vi.mock('../assetDrop/assetDropServices', () => ({ browserAssetDropServices: {} }));
vi.mock('../assetDrop/assetDropEvents', () => ({ attachAssetDropEvents: (...args: unknown[]) => { host.attach(...args); return host.detach; } }));
vi.mock('../../utils/canvasRenderScale', () => ({ canvasPointerEventToWorld: (x: number, y: number, view: any) => ({ x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom }) }));
import { useCanvasAssetDrop } from '../assetDrop/useCanvasAssetDrop';
function setup() {
    const document = createGenerationDocumentSession(); document.commit('A', false);
    return {
        document, canvasRef: { current: {} }, viewRef: { current: { x: 100, y: 50, zoom: 2 } }, nodesRef: { current: [] },
        setNodes: vi.fn(), setSelectedNodeId: vi.fn(), setSelectedNodeIds: vi.fn(), materialFolders: [],
        resolvePose: vi.fn(), reconcileViewport: vi.fn(), endInteraction: vi.fn(), generateId: () => 'id', suspended: false,
    } as unknown as AssetDropBindings;
}
function render(r: AssetDropBindings) { host.cursor = 0; return useCanvasAssetDrop(r); }
describe('asset drop React adapter lifetime', () => {
    beforeEach(() => { host.slots = []; host.cursor = 0; vi.clearAllMocks(); vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 800 }); });
    afterEach(() => { host.slots.forEach(slot => slot.cleanup?.()); vi.unstubAllGlobals(); });
    it('keeps listeners stable across node/progress/material renders but reads latest callbacks', () => {
        const r = setup(); render(r); const changed = { ...r, endInteraction: vi.fn(), materialFolders: [{}] as any };
        for (let i = 0; i < 100; i++) render(changed);
        expect(host.attach).toHaveBeenCalledOnce(); expect(host.read()).toBe(changed);
    });
    it('detaches and cancels on canvas suspension, then reattaches to the returned canvas', () => {
        const r = setup(); render(r); render({ ...r, suspended: true }); expect(host.detach).toHaveBeenCalledOnce(); expect(host.runtime.cancel).toHaveBeenCalledOnce();
        render(r); expect(host.attach).toHaveBeenCalledTimes(2);
    });
    it('invalidates transactions on project replacement and disposes them on unmount', () => {
        const r = setup(); render(r); r.document.replace('B', false); expect(host.runtime.cancel).toHaveBeenCalledOnce();
        host.slots.forEach(slot => slot.cleanup?.()); host.slots = [];
        expect(host.runtime.dispose).toHaveBeenCalledOnce(); expect(host.detach).toHaveBeenCalledOnce();
    });
    it('captures the local Skill button drop point immediately with the existing view conversion', async () => {
        const r = setup(), actions = render(r);
        await actions.sendLocalSkillImageToCanvas({ rootPath: ' root ', relPath: ' a.png ' }, { x: 500, y: 450 });
        expect(host.runtime.insert).toHaveBeenCalledWith({ type: 'local-skill-image', rootPath: 'root', relPath: 'a.png' }, { x: 200, y: 200 });
        await actions.sendLocalSkillImageToCanvas({ rootPath: 'root', relPath: 'b.png' });
        expect(host.runtime.insert).toHaveBeenLastCalledWith(expect.any(Object), { x: 200, y: 175 });
    });
});
