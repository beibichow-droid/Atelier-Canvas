import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { prepareSelectionDragDuplicate, duplicateSelectionDragConnections } from '../selectionDrag/selectionDragDuplicate';
function setup() {
    let count = 0;
    const source = [
        { id: 'a', type: 'input-image', x: 10, y: 20, nodeName: '素材', content: 'data:image/png;base64,AA', markers: [{ id: 'mark', x: 1, y: 2 }] },
        { id: 'b', type: 'gen-video', x: 100, y: 200, width: 640, height: 360, nodeName: '视频_1', isGenerating: true, content: 'old-result',
            videoPosterUrl: 'blob:poster',
            settings: { modelId: 'test-model', resolution: '4K', duration: 6, generationVersions: ['old'], _executeTrigger: 3,
                _localVideoPlaybackUrl: 'blob:prev-video', _canvasDisplayPreviewUrl: 'blob:poster', _useCanvasPreviewDisplay: true,
                seedanceMaterials: [{ id: 'seedance-conn-a-0', url: 'data:image/png;base64,AA' }], seedanceDismissedMaterialIds: ['seedance-conn-a-0'] } },
    ] as unknown as CanvasNode[];
    const generateId = () => 'copy-' + (++count);
    const plan = prepareSelectionDragDuplicate(new Set(['a', 'b']), source, generateId, (_id, p) => ({ x: p.x + 5, y: p.y + 7 }))!;
    return { source, plan, generateId };
}
describe('selection Alt duplicate plan', () => {
    it('copies visible positions and marker IDs without mutating originals', () => {
        const { source, plan } = setup();
        expect(plan.nodes[0]).toMatchObject({ x: 15, y: 27, content: source[0].content, nodeName: '素材_1' });
        expect(plan.nodes[0].markers?.[0].id).not.toBe('mark');
        expect(plan.nodes[0].markers?.[0]).not.toBe(source[0].markers?.[0]);
        expect(source[0]).toMatchObject({ x: 10, y: 20 }); expect(source[1].isGenerating).toBe(true);
    });
    it('clears generation output/runtime state but retains model, quality, duration and frame size', () => {
        const { plan } = setup(), copy = plan.nodes[1];
        expect(copy).toMatchObject({ content: '', isGenerating: false, width: 640, height: 360, settings: { modelId: 'test-model', resolution: '4K', duration: 6 } });
        expect(copy.settings?.generationVersions).toBeUndefined(); expect(copy.settings?._executeTrigger).toBeUndefined();
        expect(copy.settings?._localVideoPlaybackUrl).toBeUndefined();
        expect(copy.settings?._canvasDisplayPreviewUrl).toBeUndefined();
        expect(copy.settings?._useCanvasPreviewDisplay).toBeUndefined();
        expect(copy.videoPosterUrl).toBeUndefined();
    });
    it('rewrites material reference IDs to the copied source node', () => {
        const { plan } = setup();
        expect(plan.nodes[1].settings?.seedanceMaterials?.[0].id).toBe('seedance-conn-' + plan.idMap.get('a') + '-0');
        expect(plan.nodes[1].settings?.seedanceDismissedMaterialIds).toEqual(['seedance-conn-' + plan.idMap.get('a') + '-0']);
    });
    it('preserves incoming/outgoing external edges as well as internal edges', () => {
        const { plan, generateId } = setup();
        const edges = [
            { id: 'internal', from: 'a', to: 'b', fromPort: 'image' },
            { id: 'in', from: 'outside', to: 'a' }, { id: 'out', from: 'b', to: 'outside' },
            { id: 'other', from: 'x', to: 'y' },
        ] as Connection[];
        const copies = duplicateSelectionDragConnections(edges, plan.idMap, generateId);
        expect(copies).toHaveLength(3);
        expect(copies.map(c => [c.from, c.to])).toEqual([[plan.idMap.get('a'), plan.idMap.get('b')], ['outside', plan.idMap.get('a')], [plan.idMap.get('b'), 'outside']]);
        expect(copies[0]).toMatchObject({ fromPort: 'image' }); expect(edges[0].from).toBe('a');
        expect(new Set(copies.map(c => c.id)).size).toBe(3);
    });
    it('refuses a single selection and tolerates stale/deleted selected IDs', () => {
        const { source, generateId } = setup();
        expect(prepareSelectionDragDuplicate(new Set(['a']), source, generateId, (_id, p) => p)).toBeNull();
        expect(prepareSelectionDragDuplicate(new Set(['gone1', 'gone2']), source, generateId, (_id, p) => p)).toBeNull();
    });
    it('does not copy a hidden upstream prompt into the Alt-copied video node', () => {
        let count = 0;
        const source = [
            { id: 'text-a', type: 'text-node', x: 0, y: 0, nodeName: '文本', settings: { text: '上游提示词正文' } },
            { id: 'b', type: 'gen-video', x: 100, y: 200, width: 640, height: 360, nodeName: '视频_1', prompt: '上游提示词正文' },
        ] as unknown as CanvasNode[];
        const connections = [{ id: 'c1', from: 'text-a', to: 'b' }] as Connection[];
        const plan = prepareSelectionDragDuplicate(
            new Set(['text-a', 'b']),
            source,
            () => 'copy-' + (++count),
            (_id, p) => p,
            connections,
        )!;
        const videoCopy = plan.nodes.find((n) => n.type === 'gen-video');
        expect(videoCopy?.prompt).toBe('');
    });
});
