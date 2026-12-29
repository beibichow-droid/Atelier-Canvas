import { expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../../../types';
import { imageNode } from '../media/__tests__/mediaFixture';
import { publishEditImageResult, failEditImageResult, type EditResultPorts, type EditResultMeta } from './editResultPublication';
import { createEditRunOwnership } from './editRunOwnership';
function fixture(region = false) {
    let nodes: CanvasNode[] = [imageNode(), { ...imageNode('preview'), _expandPending: true, _expandTaskStartTime: 100 } as CanvasNode];
    let history: HistoryItem[] = [{ id: 'task', type: 'image', url: '', time: 'now', status: 'generating', progress: 5, modelName: 'test' }];
    let valid = true, queued = false; const writes: Array<() => void> = [];
    const ports: EditResultPorts = { valid: () => valid, currentSource: () => nodes[0], now: () => 1100, generateId: () => 'layer',
        setNodes: update => { const write = () => { nodes = typeof update === 'function' ? update(nodes) : update; }; if (queued) writes.push(write); else write(); },
        setHistory: update => { const write = () => { history = typeof update === 'function' ? update(history) : update; }; if (queued) writes.push(write); else write(); },
        beforeAppend: vi.fn(), selectLayer: vi.fn(), thumbnail: vi.fn(), invalidate: vi.fn() };
    const meta: EditResultMeta = { historyId: 'task', startedAt: 100, source: nodes[0], previewNodeId: region ? null : 'preview',
        prompt: 'effective', rawPrompt: 'raw', modelName: 'model', modelId: 'model-id', ratio: 'Auto', resolution: '4K',
        bounds: region ? { x: 1, y: 2, width: 40, height: 20 } : null, width: 4096, height: 2048 };
    return { ports, meta, get nodes() { return nodes; }, get history() { return history; },
        replace(next: CanvasNode[]) { nodes = next; }, deleteHistory() { history = []; }, invalidate() { valid = false; },
        defer() { queued = true; }, flush() { while (writes.length) writes.shift()!(); } };
}
const result = { displayUrl: 'https://test/thumbnails/a.webp', layerContent: 'https://test/images/a.png', historyExtras: { _globalOssUrlOnly: true } };
it('publishes history and matching pending preview with model, timing and OSS fields', () => {
    const f = fixture(); publishEditImageResult(f.ports, f.meta, result);
    expect(f.history[0]).toMatchObject({ status: 'completed', url: result.displayUrl, ratio: '4096:2048', generationTime: '1.0s', _globalOssUrlOnly: true });
    expect(f.nodes[1]).toMatchObject({ content: result.layerContent, width: 420, height: 420, settings: { editImagePrompt: 'raw', editImageResolution: '4K' } });
});
it('region result appends to latest document layers, including edits queued after generation started', () => {
    const f = fixture(true); f.defer(); publishEditImageResult(f.ports, f.meta, result);
    f.replace([{ ...f.nodes[0], settings: { editImageLayers: [{ id: 'concurrent', content: 'existing' }], prompt: 'keep' } }, f.nodes[1]]); f.flush();
    expect((f.nodes[0].settings?.editImageLayers as { id: string }[]).map(l => l.id)).toEqual(['concurrent', 'layer']);
    expect(f.nodes[0].settings?.prompt).toBe('keep'); expect(f.ports.beforeAppend).toHaveBeenCalledTimes(1);
});
it('source replacement keeps paid result in history but does not attach it to the replacement', () => {
    const f = fixture(true); f.replace([{ ...f.nodes[0], content: 'new-source' }, f.nodes[1]]);
    publishEditImageResult(f.ports, f.meta, result); expect(f.history[0].status).toBe('completed');
    expect(f.nodes[0].settings?.editImageLayers).toBeUndefined(); expect(f.ports.selectLayer).not.toHaveBeenCalled();
});
it('preview replaced by user is not overwritten by completion or failure', () => {
    const f = fixture(); f.replace([f.nodes[0], imageNode('preview', { content: 'manual' })]);
    publishEditImageResult(f.ports, f.meta, result); failEditImageResult(f.ports, f.meta, 'old error');
    expect(f.nodes[1]).toMatchObject({ content: 'manual' }); expect(f.nodes[1].errorMsg).toBeUndefined();
});
it('does not resurrect an explicitly deleted history entry', () => {
    const f = fixture(); f.deleteHistory(); publishEditImageResult(f.ports, f.meta, result); expect(f.history).toEqual([]);
});
it('project switch rejects queued completion and delayed thumbnail history updates', () => {
    const f = fixture(); f.defer(); publishEditImageResult(f.ports, f.meta, result);
    const historyWriter = vi.mocked(f.ports.thumbnail).mock.calls[0][2]; f.invalidate(); f.flush();
    historyWriter(previous => previous.map(h => ({ ...h, thumbnailUrl: 'late' }))); f.flush();
    expect(f.history[0].status).toBe('generating'); expect(f.history[0].thumbnailUrl).toBeUndefined(); expect(f.nodes[1].content).toBe('https://test/old.png');
});
it('late failure after project switch cannot alter the new document', () => {
    const f = fixture(); f.defer(); failEditImageResult(f.ports, f.meta, 'old'); f.invalidate(); f.flush();
    expect(f.history[0].status).toBe('generating'); expect(f.nodes[1].errorMsg).toBeUndefined();
});
it('UI ownership blocks double dispatch and old finally cannot clear a newer run', () => {
    const scope = createEditRunOwnership(); let valid = true;
    const old = scope.begin(() => valid)!; expect(scope.begin(() => true)).toBeNull();
    valid = false; const next = scope.begin(() => true)!;
    expect(old.finish()).toBe(false); expect(next.current()).toBe(true); expect(next.finish()).toBe(true); expect(scope.busy()).toBe(false);
});
