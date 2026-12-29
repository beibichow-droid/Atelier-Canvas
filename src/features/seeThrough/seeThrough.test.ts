import { afterEach, expect, it, vi } from 'vitest';
import { CHARACTER_PARTS, DEFAULT_SEE_THROUGH, SEE_THROUGH_CONFIG, characterPartLabel, moveCharacterLayer, type CharacterLayer } from './seeThrough';
import { deleteCharacterHistory, prepareCharacterLocal, runCharacterLocal } from './seeThroughRuntime';
import { addDeletedHistoryIds } from '../../utils/historyPersistence';
import type { HistoryItem } from '../../types';
import { localComfyResponse, localModelCommand } from '../../services/localModels';

vi.mock('../../services/localModels', () => ({ localComfyResponse: vi.fn(), localModelCommand: vi.fn() }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ blobToDataURL: async () => 'data:image/png;base64,source', getBlobFromUrl: async () => new Blob(['pixels']) }));
vi.mock('../../services/layerSplitApi', () => ({ storeLayerSplitBlobs: vi.fn() }));
vi.mock('../../app/studioShell/toolboxPsd', () => ({ encodeLayeredPsd: vi.fn() }));
vi.mock('../../app/studioShell/studioMotionAssets', () => ({ readMotionAssetFile: vi.fn(), motionHistoryAsset: vi.fn() }));
vi.mock('../../utils/historyPersistence', () => ({ persistHistoryToStorage: vi.fn(), addDeletedHistoryIds: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('keeps the 23 V3 part labels and native aliases', () => {
    expect(CHARACTER_PARTS).toHaveLength(23);
    expect(characterPartLabel('face')).toBe('脸部');
    expect(characterPartLabel('hairf')).toBe('前发');
    expect(characterPartLabel('unknown')).toBe('unknown');
});

it('offers the dedicated See-through model without requiring an unrelated Flux provider', () => {
    expect(SEE_THROUGH_CONFIG.localComfy).toEqual({ providerId: 'atelier-see-through', model: 'see-through' });
    expect(SEE_THROUGH_CONFIG.key).toBe('');
});
it('deletes only the selected character round through persistent history tombstones', () => {
    const items = [{ id: 'a', studioTool: 'see-through', layerSplitGroupId: 'round' },
        { id: 'b', studioTool: 'see-through', layerSplitGroupId: 'other' },
        { id: 'c', studioTool: 'other', layerSplitGroupId: 'round' }] as unknown as HistoryItem[];
    expect([...deleteCharacterHistory(items, 'round')]).toEqual(['a']);
    expect(addDeletedHistoryIds).toHaveBeenCalledWith(new Set(['a']));
    expect(items).toHaveLength(3);
});

it('native inference reuses local task lifecycle and never calls a remote image model', async () => {
    const config = SEE_THROUGH_CONFIG;
    vi.mocked(localComfyResponse).mockResolvedValue(new Response(JSON.stringify({ data: [{ name: 'hairf', url: 'data:image/png;base64,pixels' }] })));
    const task = { taskId: 'unique-task', nodeId: 'tool-owner', isCurrent: () => true, onProgress: vi.fn() };
    expect((await runCharacterLocal(config, new Blob(['source']), DEFAULT_SEE_THROUGH, task))[0].name).toBe('前发');
    expect(localComfyResponse).toHaveBeenCalledWith(config, { images: ['data:image/png;base64,source'], seeThrough: DEFAULT_SEE_THROUGH }, task);
    vi.mocked(localComfyResponse).mockResolvedValue(new Response(JSON.stringify({ data: [] })));
    await expect(runCharacterLocal(config, new Blob(), DEFAULT_SEE_THROUGH, task)).rejects.toThrow('没有返回');
});
it('reports download bytes, repeats cancellation until acknowledged and clears polling without generating', async () => {
    vi.useFakeTimers();
    let stopped = false, finish!: () => void;
    const report = vi.fn();
    vi.mocked(localModelCommand).mockImplementation(async command => {
        if (command === 'see_through_install') return new Promise<void>(resolve => { finish = resolve; });
        return { phase: 'downloading', message: 'model.safetensors', receivedBytes: 32, totalBytes: 64, root: 'chosen-cache' };
    });
    const task = prepareCharacterLocal(DEFAULT_SEE_THROUGH, () => stopped, report);
    const rejected = expect(task).rejects.toThrow('已停止');
    await vi.advanceTimersByTimeAsync(450);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ receivedBytes: 32, totalBytes: 64, root: 'chosen-cache' }));
    stopped = true; await vi.advanceTimersByTimeAsync(800);
    expect(vi.mocked(localModelCommand).mock.calls.filter(([command]) => command === 'see_through_install_cancel')).toHaveLength(2);
    finish(); await rejected;
    expect(vi.getTimerCount()).toBe(0); expect(localComfyResponse).not.toHaveBeenCalled();
});
it('reordering does not lose hidden layers or change the prior stack', () => {
    const layers = [{ id: 'front', visible: false }, { id: 'back', visible: true }] as CharacterLayer[];
    expect(moveCharacterLayer(layers, 0, 1).map(layer => layer.id)).toEqual(['back', 'front']);
    expect(layers[0]).toEqual({ id: 'front', visible: false });
    expect(moveCharacterLayer(layers, 0, -1)).toBe(layers);
});
