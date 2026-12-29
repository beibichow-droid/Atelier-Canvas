import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { createProjectMediaPublisher, mergeProjectMedia } from './projectMediaPublication';

const fixtureNode = (id: string): CanvasNode => ({
    id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: '', settings: { marker: id },
});

describe('background project media publication', () => {
    it('preserves layout/name edits, order, additions and deletions without reviving deleted nodes', () => {
        const a = fixtureNode('a'), b = fixtureNode('b'), added = fixtureNode('new');
        const live = [added, { ...a, x: 90, width: 500, nodeName: 'new name' }];
        const merged = mergeProjectMedia([a, b], [{ ...a, content: 'preview' }, { ...b, content: 'deleted' }], live);
        expect(merged).toEqual([added, { ...live[1], content: 'preview' }]);
        expect(merged[0]).toBe(added); expect(a.content).toBe('');
    });
    for (const edit of ['content', 'type'] as const) it(`vetoes stale media when ${edit} changed`, () => {
        const a = fixtureNode('a'), live: CanvasNode[] = [{ ...a, [edit]: edit === 'type' ? 'gen-image' : 'user-media' }];
        expect(mergeProjectMedia([a], [{ ...a, content: 'old-preview', settings: { stale: true } }], live)).toBe(live);
    });
    it('still backfills preview after unrelated settings edits and keeps the live prompt', () => {
        const a = fixtureNode('a'), live: CanvasNode[] = [{ ...a, settings: { ...a.settings, prompt: 'new' } }];
        const merged = mergeProjectMedia([a], [{ ...a, content: 'preview', settings: { ...a.settings, stale: true } }], live);
        expect(merged[0]).toMatchObject({
            content: 'preview',
            settings: { marker: 'a', prompt: 'new', stale: true },
            x: a.x,
        });
        expect(merged).not.toBe(live);
    });
    it('preserves live array identity for unchanged/unrelated results', () => {
        const a = fixtureNode('a'), live = [a];
        expect(mergeProjectMedia(live, [a], live)).toBe(live);
        expect(mergeProjectMedia(live, [{ ...a }], live)).toBe(live);
        expect(mergeProjectMedia([], [fixtureNode('other')], live)).toBe(live);
    });
    it('rechecks session and user edits when queued React updaters actually execute', () => {
        const a = fixtureNode('a'); let active = true;
        const queued: Array<(nodes: CanvasNode[]) => CanvasNode[]> = [];
        const publish = createProjectMediaPublisher([a], action => { if (typeof action === 'function') queued.push(action); }, () => active);
        publish([{ ...a, content: 'late' }]);
        const edited = [{ ...a, content: 'new' }]; expect(queued[0](edited)).toBe(edited);
        active = false; const replacement = [fixtureNode('b')]; expect(queued[0](replacement)).toBe(replacement);
        publish([a]); expect(queued).toHaveLength(1);
    });
    it('supports sequential producer functional patches and pure updater replay', () => {
        const a = fixtureNode('a'); let live = [a]; const queued: Array<(nodes: CanvasNode[]) => CanvasNode[]> = [];
        const publish = createProjectMediaPublisher(live, action => { if (typeof action === 'function') queued.push(action); }, () => true);
        publish(nodes => nodes.map(node => ({ ...node, content: 'first' })));
        publish(nodes => nodes.map(node => ({ ...node, settings: { ...node.settings, preview: true } })));
        live = queued[0](live); const beforeSecond = live;
        live = queued[1](live); expect(live[0]).toMatchObject({ content: 'first', settings: { preview: true } });
        expect(queued[1](beforeSecond)).toEqual(live);
    });
});
