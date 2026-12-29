import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../../types';
import { applyStoryboardCanvasPick, connectPickedReference, hasCanvasPickTarget, togglePickedReference } from '../canvasPickUpdates';
const node = (id: string, type: CanvasNode['type'], content = ''): CanvasNode => ({ id, type, content, x: 0, y: 0, width: 100, height: 100 });
const a = node('a', 'input-image', 'data:image/png;base64,YQ=='), b = node('b', 'input-image', 'data:image/png;base64,Yg=='), target = node('g', 'gen-image');
const pick = { boardNodeId: 'board', shotId: 'shot', pickKind: 'ref' as const };
const firstShot = (node: CanvasNode) => (node.settings!.shots as Record<string, unknown>[])[0];
const board = (): CanvasNode => ({ ...node('board', 'storyboard-node'), settings: { shots: [{ id: 'shot', prompt: '保留编辑', model: 'veo3', image_url: 'old' }] } });
describe('reference connection policy', () => {
    it('multi-picks sequential sources and toggles only the default port from the latest document', () => {
        const keep: Connection = { id: 'style', from: 'a', to: 'g', inputType: 'sref' };
        const nodes = [a, b, target];
        const one = togglePickedReference([keep], nodes, 'a', 'g', 'default', 'a-edge');
        const two = togglePickedReference(one, nodes, 'b', 'g', 'default', 'b-edge');
        expect(two).toEqual([keep, { id: 'a-edge', from: 'a', to: 'g' }, { id: 'b-edge', from: 'b', to: 'g' }]);
        const next = togglePickedReference(two, nodes, 'a', 'g', 'default', 'unused');
        expect(next).toEqual([keep, two[2]]);
        expect(togglePickedReference([{ id: 'legacy', from: 'a', to: 'g', inputType: 'default' }], nodes, 'a', 'g', 'default', 'unused')).toEqual([]);
        expect(togglePickedReference(two, [a, b], 'a', 'g', 'default', 'unused')).toBe(two);
    });
    it('appends default without disturbing other edges and refuses a duplicate', () => {
        const prior: Connection[] = [{ id: 'other', from: 'b', to: 'g', inputType: 'sref' }];
        const next = connectPickedReference(prior, [a, b, target], 'a', 'g', 'default', 'new');
        expect(next).toEqual([...prior, { id: 'new', from: 'a', to: 'g' }]); expect(next[0]).toBe(prior[0]);
        expect(connectPickedReference(next, [a, target], 'a', 'g', 'default', 'duplicate')).toBe(next);
    });
    it.each(['oref', 'sref'] as const)('replaces only the %s slot', mode => {
        const prior: Connection[] = [{ id: 'slot', from: 'b', to: 'g', inputType: mode }, { id: 'keep', from: 'b', to: 'g' }];
        const next = connectPickedReference(prior, [a, b, target], 'a', 'g', mode, 'new');
        expect(next).toEqual([prior[1], { id: 'new', from: 'a', to: 'g', inputType: mode }]);
    });
    it('rejects deleted/self/incompatible sources without changing references', () => {
        const empty: Connection[] = [];
        expect(connectPickedReference(empty, [a], 'a', 'g', 'default', 'new')).toBe(empty);
        expect(connectPickedReference(empty, [target], 'g', 'g', 'default', 'new')).toBe(empty);
        expect(connectPickedReference(empty, [node('v', 'video-input', 'https://x.test/v.mp4'), target], 'v', 'g', 'default', 'new')).toBe(empty);
    });
});
describe('storyboard document update', () => {
    it('appends paired references and preserves unrelated node/shot data', () => {
        const before = [a, b, board()];
        const next = applyStoryboardCanvasPick(before, pick, 'a');
        const shot = firstShot(next[2]);
        expect(shot.image_urls).toEqual(['old', a.content]); expect(shot.image_thumb_urls).toEqual(['old', a.content]);
        expect(shot.prompt).toBe('保留编辑'); expect(next[0]).toBe(a); expect(firstShot(before[2]).image_urls).toBeUndefined();
    });
    it('merges sequential completions from latest document and avoids duplicate images', () => {
        const one = applyStoryboardCanvasPick([a, b, board()], pick, 'a');
        const two = applyStoryboardCanvasPick(one, pick, 'b');
        expect(firstShot(two[2]).image_urls).toEqual(['old', a.content, b.content]);
        expect(applyStoryboardCanvasPick(two, pick, 'b')).toBe(two);
    });
    it.each(['startFrame', 'endFrame'] as const)('writes %s without changing references', pickKind => {
        const next = applyStoryboardCanvasPick([a, board()], { ...pick, pickKind }, 'a');
        expect(firstShot(next[1])).toMatchObject({ [pickKind]: a.content, image_url: 'old', prompt: '保留编辑' });
    });
    it('does not resurrect deleted boards, shots, or sources', () => {
        const nodes = [a, board()];
        expect(applyStoryboardCanvasPick(nodes, { ...pick, shotId: 'deleted' }, 'a')).toBe(nodes);
        expect(applyStoryboardCanvasPick(nodes, { ...pick, boardNodeId: 'deleted' }, 'a')).toBe(nodes);
        expect(applyStoryboardCanvasPick(nodes, pick, 'deleted')).toBe(nodes);
        expect(hasCanvasPickTarget(nodes, { kind: 'storyboard', target: { ...pick, shotId: 'deleted' } })).toBe(false);
    });
    it('preserves complete thumbnail pairing and the existing reference limit', () => {
        const urls = Array.from({ length: 14 }, (_, i) => 'original-' + i);
        const thumbs = urls.map(url => 'thumb-' + url);
        const full = { ...board(), settings: { shots: [{ id: 'shot', image_urls: urls, image_thumb_urls: thumbs }] } };
        const next = applyStoryboardCanvasPick([a, full], pick, 'a');
        expect(firstShot(next[1]).image_urls).toEqual(urls);
        expect(firstShot(next[1]).image_thumb_urls).toEqual(thumbs);
    });
    it('ignores malformed persisted shot lists instead of throwing', () => {
        const malformed = { ...board(), settings: { shots: [null] } };
        const nodes = [a, malformed];
        expect(applyStoryboardCanvasPick(nodes, pick, 'a')).toBe(nodes);
        expect(hasCanvasPickTarget(nodes, { kind: 'storyboard', target: pick })).toBe(false);
    });
});
