import { describe, expect, it, vi } from 'vitest';
import { createGroupDragVisuals } from '../groupDrag/groupDragVisuals';
import type { GroupDragSnapshot } from '../groupDrag/groupDragGeometry';

const element = (id = '', base = '') => ({ style: { transform: base, willChange: '', left: '', top: '' }, isConnected: true, getAttribute: () => id }) as unknown as HTMLElement;
function setup(base = 'translate(-50%, -100%)') {
    const elements = new Map([['data-node-id:a', element('a')], ['data-group-frame-bg:g', element()], ['data-group-frame:g', element()], ['data-group-toolbar-wrap:g', element('', base)]]);
    const snapshot: GroupDragSnapshot = { groupId: 'g', nodeIds: ['a'], positions: new Map([['a', { x: 10, y: 20 }]]), frame: { x: 0, y: 0, width: 200, height: 100 } };
    const host = { find: vi.fn((attribute: string, id: string) => elements.get(`${attribute}:${id}`) || null), transform: vi.fn(() => 'none') };
    return { elements, host, visuals: createGroupDragVisuals(snapshot, host) };
}
describe('group drag DOM projection', () => {
    it('moves nodes and chrome together and keeps toolbar anchor transform', () => {
        const s = setup(); s.visuals.paint({ x: 30, y: 40 });
        expect(s.elements.get('data-node-id:a')!.style.transform).toBe('translate3d(40px, 60px, 0)');
        expect(s.elements.get('data-group-frame:g')!.style.transform).toBe('translate3d(30px, 40px, 0)');
        expect(s.elements.get('data-group-toolbar-wrap:g')!.style.transform).toBe('translate3d(30px, 40px, 0) translate(-50%, -100%)');
    });
    it('rebinds a node remounted by a generation callback', () => {
        const s = setup(); s.visuals.paint({ x: 1, y: 1 }); const old = s.elements.get('data-node-id:a')!;
        Object.defineProperty(old, 'isConnected', { value: false }); const replacement = element('a'); s.elements.set('data-node-id:a', replacement);
        s.visuals.paint({ x: 40, y: 50 }); expect(replacement.style.transform).toBe('translate3d(50px, 70px, 0)');
        s.visuals.cleanup({ x: 40, y: 50 }, true, true); expect(replacement.style.willChange).toBe('');
    });
    it('rebinds chrome every frame without compounding toolbar offsets', () => {
        const s = setup(); s.visuals.paint({ x: 10, y: 10 }); const toolbar = element('', 'translate(-50%, -100%)');
        s.elements.set('data-group-toolbar-wrap:g', toolbar); s.visuals.paint({ x: 20, y: 20 });
        expect(toolbar.style.transform).toBe('translate3d(20px, 20px, 0) translate(-50%, -100%)');
    });
    it('caches an empty toolbar base rather than mistaking the prior drag offset for an anchor', () => {
        const s = setup(''); s.visuals.paint({ x: 10, y: 10 }); s.visuals.paint({ x: 20, y: 20 });
        expect(s.elements.get('data-group-toolbar-wrap:g')!.style.transform).toBe('translate3d(20px, 20px, 0)');
        expect(s.host.transform).toHaveBeenCalledOnce();
    });
    it('cleans temporary styles and anchors the toolbar at the committed frame', () => {
        const s = setup(); s.visuals.paint({ x: 30, y: 40 }); s.visuals.cleanup({ x: 30, y: 40 }, true, true);
        expect(s.elements.get('data-group-frame:g')!.style.transform).toBe(''); const toolbar = s.elements.get('data-group-toolbar-wrap:g')!;
        expect(toolbar.style.left).toBe('130px'); expect(toolbar.style.top).toBe('40px');
        for (const el of s.elements.values()) expect(el.style.willChange).toBe('');
    });
    it('cancel restores the original toolbar base but a replaced project keeps its own anchor', () => {
        const s = setup(); s.visuals.paint({ x: 50, y: 50 }); s.visuals.cleanup({ x: 0, y: 0 }, false, true);
        expect(s.elements.get('data-group-toolbar-wrap:g')!.style.transform).toBe('translate(-50%, -100%)');
        const replacement = element('', 'new-project-anchor'); s.elements.set('data-group-toolbar-wrap:g', replacement);
        s.visuals.cleanup({ x: 0, y: 0 }, false, false); expect(replacement.style.transform).toBe('new-project-anchor');
    });
    it('tolerates deleted or virtualized nodes and chrome during cleanup', () => {
        const s = setup(); s.elements.clear(); expect(() => { s.visuals.paint({ x: 1, y: 1 }); s.visuals.cleanup({ x: 1, y: 1 }, true, true); }).not.toThrow();
    });
    it('a replaced or failed-to-open document restores its current layout, never the old drag origin', () => {
        const s = setup(); s.visuals.paint({ x: 100, y: 200 });
        s.visuals.restoreDocument([{ id: 'a', x: 700, y: 900 } as any], { x: 600, y: 800, width: 300, height: 200 });
        s.visuals.cleanup({ x: 0, y: 0 }, false, false);
        expect(s.elements.get('data-node-id:a')!.style.transform).toBe('translate3d(700px, 900px, 0)');
        expect(s.elements.get('data-group-toolbar-wrap:g')!.style.left).toBe('750px');
    });
});
