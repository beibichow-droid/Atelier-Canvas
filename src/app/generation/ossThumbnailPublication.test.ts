import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createOssThumbnailPublication, shouldDeferImageResultPresentation } from './ossThumbnailPublication';
import { bindGenerationMediaNodeUpdate } from './generationNodeWriteTypes';
import { GenerationTerminalCommitQueue } from '../../utils/generationTerminalCommitQueue';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import type { CanvasNode, HistoryItem } from '../../types';
const thumb = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/thumbnails/task.webp';
function fixture() {
    let valid = true;
    let history: HistoryItem[] = [{ id: 'task', type: 'image', url: '', time: '', status: 'generating', progress: 99, modelName: 'test' }];
    const patches: Partial<CanvasNode>[] = [], queue = new GenerationTerminalCommitQueue();
    const publication = createOssThumbnailPublication({
        taskId: 'task', nodeId: 'node', valid: () => valid,
        enqueue: (key, callback) => queue.enqueue(key, callback),
        setHistory: update => { history = typeof update === 'function' ? update(history) : update; },
        updateNode: (_id, patch) => { expect(history[0].thumbnailUrl).toBe(thumb); patches.push(patch); },
    });
    return { publication, queue, patches, get history() { return history; }, invalidate: () => { valid = false; } };
}
it('OSS never paints API HTTPS originals before preparing a thumbnail', () => {
    expect(shouldDeferImageResultPresentation(true, false, false)).toBe(true);
    expect(shouldDeferImageResultPresentation(false, false, false)).toBe(false);
    expect(shouldDeferImageResultPresentation(false, false, true)).toBe(true);
});
it('local cache keeps the generating shell until the disk preview instead of a gray remote placeholder', () => {
    expect(shouldDeferImageResultPresentation(false, true, false)).toBe(true);
});
it('shows the early thumbnail but keeps the task running until its original is published', () => {
    const f = fixture();
    f.publication.displayReady({ displayUrl: thumb, imageWidth: 4096, imageHeight: 2304 });
    expect(f.patches).toEqual([]); f.queue.flush();
    expect(f.history[0]).toMatchObject({ status: 'generating', progress: 99, url: thumb, thumbnailUrl: thumb });
    expect(f.history[0].ossUploaded).not.toBe(true);
    expect(f.patches[0]).toMatchObject({ content: thumb, thumbnailUrl: thumb, isGenerating: true,
        settings: { isGenerating: true, progress: 99, _ossUrlOnlyMode: true, imageSize: '4096×2304' } });
});
it('closed history compaction retains the early thumbnail', () => {
    const f = fixture(); f.publication.displayReady({ displayUrl: thumb }); f.queue.flush();
    expect(packHistoryForClosedPanelMemory(f.history)[0].thumbnailUrl).toBe(thumb);
});
it('ignores raw images, base64 and non-primary slots; emits primary only once', () => {
    const f = fixture();
    for (const value of ['https://bucket/images/original.png', 'data:image/png;base64,AA']) f.publication.displayReady({ displayUrl: value });
    f.publication.displayReady({ displayUrl: thumb, index: 1 }); expect(f.queue.size).toBe(0);
    f.publication.displayReady({ displayUrl: thumb }); f.publication.displayReady({ displayUrl: thumb });
    f.queue.flush(); expect(f.patches).toHaveLength(1);
});
it('superseded task cannot publish an already queued thumbnail or change history', () => {
    const f = fixture(); f.publication.displayReady({ displayUrl: thumb }); f.invalidate(); f.queue.flush();
    expect(f.patches).toEqual([]); expect(f.history[0].status).toBe('generating');
});
it('final result supersedes queued thumbnail, preventing downgrade after fast original upload', () => {
    const f = fixture(); f.publication.displayReady({ displayUrl: thumb }); f.publication.finish(); f.queue.flush();
    expect(f.patches).toEqual([]);
    f.publication.displayReady({ displayUrl: thumb }); expect(f.queue.size).toBe(0);
});
it('new generate or project switch still completes this task history and skips canvas when updater is stale', () => {
    const unscoped = vi.fn();
    let history: HistoryItem[] = [{ id: 'task', type: 'image', url: '', time: '', status: 'generating', progress: 99, modelName: 'test' }];
    const queue = new GenerationTerminalCommitQueue();
    const publication = createOssThumbnailPublication({
        taskId: 'task', nodeId: 'node', valid: () => true,
        enqueue: (key, callback) => queue.enqueue(key, callback),
        setHistory: update => { history = typeof update === 'function' ? update(history) : update; },
        updateNode: bindGenerationMediaNodeUpdate(unscoped, () => false),
    });
    publication.displayReady({ displayUrl: thumb });
    queue.flush();
    expect(history[0]).toMatchObject({ status: 'generating', progress: 99, thumbnailUrl: thumb });
    expect(unscoped).not.toHaveBeenCalled();
    const host = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(host).toContain('createOssThumbnailPublication');
    expect(host).toContain('valid: () => true');
    expect(host).toContain('bindGenerationMediaNodeUpdate(updateNode, () => !isStaleGenerationTask(node.id, taskId))');
    expect(host).toContain("return { generate, generateMusic, generateSpeech, runExpandImage, runEditImage, generateChartBatch }");
    const source = fs.readFileSync(path.resolve('src/app/generation/ossThumbnailPublication.ts'), 'utf8');
    expect(source).not.toContain('beginGenerationRunWrites');
    expect(source).not.toContain('new FormData');
});

it('terminal queue preserves earlier history operation then thumbnail ordering', () => {
    const f = fixture(), order: string[] = [];
    f.queue.enqueue({}, () => { order.push('prior history'); expect(f.history[0].status).toBe('generating'); });
    f.publication.displayReady({ displayUrl: thumb });
    f.queue.flush(1); expect(f.patches).toHaveLength(0);
    f.queue.flush(1); expect(order).toEqual(['prior history']); expect(f.patches).toHaveLength(1);
});

