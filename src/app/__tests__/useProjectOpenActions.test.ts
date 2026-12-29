import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectOpenRuntime } from '../projectLifecycle/projectOpenActions';

const host = vi.hoisted(() => ({ cleanup: [] as Array<() => void> }));
vi.mock('react', () => ({
    useState: (initialize: () => unknown) => [initialize()], useRef: (current: unknown) => ({ current }),
    useLayoutEffect: (effect: () => void) => effect(), useEffect: (effect: () => () => void) => { host.cleanup.push(effect()); },
}));
import { useProjectOpenActions } from '../projectLifecycle/useProjectOpenActions';

function setup() {
    const frames = new Map<number, () => void>(); let sequence = 0;
    const browser = {
        requestAnimationFrame: vi.fn(function(this: unknown, callback: () => void) {
            if (this !== browser) throw new TypeError('Illegal invocation');
            frames.set(++sequence, callback); return sequence;
        }),
        cancelAnimationFrame: vi.fn(function(this: unknown, id: number) {
            if (this !== browser) throw new TypeError('Illegal invocation'); frames.delete(id);
        }),
    };
    vi.stubGlobal('window', browser);
    vi.stubGlobal('requestAnimationFrame', browser.requestAnimationFrame);
    vi.stubGlobal('cancelAnimationFrame', browser.cancelAnimationFrame);
    const r: Omit<ProjectOpenRuntime, 'frame' | 'cancelFrame'> = {
        open: vi.fn(async () => true), download: vi.fn(async () => {}), refreshList: vi.fn(async () => {}),
        cloudListFetched: true, refreshCloudList: vi.fn(async () => {}), resetInteraction: vi.fn(), syncName: vi.fn(),
        dismissEmpty: vi.fn(), closePanel: vi.fn(), markClean: vi.fn(), success: vi.fn(), error: vi.fn(),
    };
    const nextFrame = () => { const [id, callback] = [...frames][0]; frames.delete(id); callback(); };
    return { r, browser, frames, nextFrame, actions: useProjectOpenActions(r) };
}
describe('project opening browser adapter', () => {
    beforeEach(() => { host.cleanup.length = 0; });
    afterEach(() => { for (const cleanup of host.cleanup) cleanup(); vi.unstubAllGlobals(); });
    it.each(['panel', 'switcher', 'cloud'] as const)('keeps browser receiver binding for %s open and both clean frames', async source => {
        const s = setup(); await s.actions.open('fixture', 'Name', source);
        expect(s.r.error).not.toHaveBeenCalled(); expect(s.r.syncName).toHaveBeenCalledWith('Name'); expect(s.r.success).toHaveBeenCalledOnce();
        s.nextFrame(); expect(s.r.markClean).not.toHaveBeenCalled(); s.nextFrame(); expect(s.r.markClean).toHaveBeenCalledOnce();
    });
    it('can cancel a pending frame without Illegal invocation or a late clean marker', async () => {
        const s = setup(); await s.actions.open('fixture');
        expect(() => s.actions.cancel()).not.toThrow(); expect(s.browser.cancelAnimationFrame).toHaveBeenCalledOnce();
        expect(s.frames.size).toBe(0); expect(s.r.markClean).not.toHaveBeenCalled();
    });
    it('a new open can cancel the second frame left by the previous request', async () => {
        const s = setup(); await s.actions.open('old'); s.nextFrame(); await s.actions.open('new');
        expect(s.browser.cancelAnimationFrame).toHaveBeenCalledOnce(); expect(s.r.error).not.toHaveBeenCalled();
        s.nextFrame(); s.nextFrame(); expect(s.r.markClean).toHaveBeenCalledOnce();
    });
});
