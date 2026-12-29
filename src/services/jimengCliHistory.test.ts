import { beforeEach, expect, it, vi } from 'vitest';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../types';
const m = vi.hoisted(() => ({ query: vi.fn(), image: vi.fn(), oss: vi.fn(), download: vi.fn(), asset: vi.fn() }));
vi.mock('../utils/jimengCliUrl', async original => ({ ...await original<typeof import('../utils/jimengCliUrl')>(), queryJimengCliMedia: m.query }));
vi.mock('../utils/helpers', () => ({ downloadUrlToLocal: m.download }));
vi.mock('../utils/assetStore', () => ({ assetStore: { getAssetUrl: m.asset } }));
vi.mock('../utils/globalOssMaterial', () => ({ resolveGenImageCompletion: m.image, tryResolveGenResultForGlobalOss: m.oss,
    buildHistoryItemPatchFromGlobalOss: (p: { remoteUrls: string[]; displayUrls: string[] }) => ({ url: p.displayUrls[0], _ossRemoteUrl: p.remoteUrls[0], _globalOssUrlOnly: true }),
    pickGenVideoPlaybackUrl: (p: { remoteUrls: string[] } | null, remote: string, local: string) => p?.remoteUrls[0] || local || remote,
    pickOssVideoImagePosterUrl: (url: string) => url,
}));
import { refreshJimengCliHistory } from './jimengCliHistory';
function state<T>(initial: T) {
    let value = initial;
    const set: Dispatch<SetStateAction<T>> = (next) => { value = typeof next === 'function' ? (next as (v: T) => T)(value) : next; };
    return { set, get: () => value };
}
const item = { id: 'history', type: 'video', remoteTaskId: 'remote', sourceNodeId: 'source', status: 'generating' } as HistoryItem;
const source = { id: 'source', type: 'gen-video', isGenerating: true, settings: { jimengSubmitId: 'remote' } } as CanvasNode;
beforeEach(() => { vi.resetAllMocks(); m.query.mockResolvedValue({ status: 'succeeded', urls: ['https://official/output.mp4'] }); });

it.each(['jimeng-cli-canvas-seedance2.5-draft', 'jimeng-cli-canvas-minimax-h3'])('queries the original task after %s leaves the model menu', async modelId => {
    const saved = { ...item, apiConfig: { modelId } } as HistoryItem;
    const history = state([saved]), nodes = state([source]);
    m.query.mockResolvedValue({ status: 'pending', message: '云端生成中' });
    await refreshJimengCliHistory(saved, history.set, nodes.set, []);
    expect(m.query).toHaveBeenCalledExactlyOnceWith('remote', 'video');
    expect(history.get()[0]).toMatchObject({ remoteTaskId: 'remote', apiConfig: { modelId } });
});

it('updates pending query feedback without changing content or a newer task', async () => {
    m.query.mockResolvedValue({ status: 'pending', message: '云端生成中 · 已完成 1/2 项' });
    const history = state([item]), nodes = state([{ ...source, content: 'keep' }]);
    await refreshJimengCliHistory(item, history.set, nodes.set, []);
    expect(history.get()[0].jimengStatus).toEqual({ message: '云端生成中 · 已完成 1/2 项', checkedAt: expect.any(Number) });
    expect(nodes.get()[0]).toMatchObject({ content: 'keep', settings: { progressMessage: '云端生成中 · 已完成 1/2 项' } });
    expect(m.download).not.toHaveBeenCalled();
    const newer = { ...source, settings: { jimengSubmitId: 'newer' } };
    const changedNodes = state([newer]);
    await refreshJimengCliHistory(item, history.set, changedNodes.set, []);
    expect(changedNodes.get()[0]).toBe(newer);
});

it.each(['local', 'oss'])('refreshes video history and connected preview in %s mode', async (mode) => {
    m.oss.mockResolvedValue(mode === 'oss' ? { remoteUrls: ['https://oss/videos/output.mp4'], displayUrls: ['https://oss/poster.jpg'], ossSettings: { _globalOssUrlOnly: true } } : null);
    m.asset.mockResolvedValue('blob:local-video');
    const history = state([item]), nodes = state([source, { id: 'preview', type: 'preview' } as CanvasNode]);
    await refreshJimengCliHistory(item, history.set, nodes.set, [{ id: 'edge', from: 'source', to: 'preview' }]);
    expect(history.get()[0].status).toBe('completed');
    expect(nodes.get()[0].isGenerating).toBe(false);
    expect(nodes.get()[1].previewType).toBe('video');
    expect(nodes.get()[1].content).toBe(mode === 'oss' ? 'https://oss/videos/output.mp4' : 'blob:local-video');
    expect(m.download).toHaveBeenCalledTimes(mode === 'oss' ? 0 : 1);
    expect(m.query).toHaveBeenCalledWith('remote', 'video');
});

it('keeps a newer node generation when an older task refresh completes', async () => {
    m.oss.mockResolvedValue(null); m.asset.mockResolvedValue('blob:old-video');
    const newer = { ...source, settings: { jimengSubmitId: 'new-task' }, content: 'new-content' };
    const history = state([item]), nodes = state([newer]);
    await refreshJimengCliHistory(item, history.set, nodes.set, []);
    expect(nodes.get()[0]).toBe(newer); expect(history.get()[0].status).toBe('completed');
});
it('resolves the proxy output path before saving a recovered video', async () => {
    m.query.mockResolvedValue({ status: 'succeeded', urls: ['/output/original.mp4'] });
    m.oss.mockResolvedValue(null); m.asset.mockResolvedValue(null);
    const history = state([item]);
    await refreshJimengCliHistory(item, history.set, state([source]).set, []);
    expect(m.download).toHaveBeenCalledWith('http://127.0.0.1:9531/output/original.mp4', item.id, expect.any(String));
    expect(history.get()[0].url).toBe('http://127.0.0.1:9531/output/original.mp4');
});

it('refreshes image batches without dropping the local asset mapping', async () => {
    const imageItem = { ...item, type: 'image' as const };
    m.query.mockResolvedValue({ status: 'succeeded', urls: ['https://official/a.png', 'https://official/b.png'] });
    m.image.mockResolvedValue({ usedOss: false, primaryDisplayUrl: 'blob:a', displayUrls: ['blob:a', 'blob:b'], contentAssetId: 'history', generatedImages: [] });
    const history = state([imageItem]), nodes = state([source]);
    await refreshJimengCliHistory(imageItem, history.set, nodes.set, []);
    expect(history.get()[0]._mjAssetIds).toEqual(['history', 'history_1']);
    expect(history.get()[0].mjImages).toEqual(['blob:a', 'blob:b']);
    expect(m.download).toHaveBeenCalledTimes(2);
});

it.each(['local', 'oss'])('restores CLI upscale into the existing enhancement node in %s mode', async (mode) => {
    const upscaleItem = { ...item, type: 'image' as const, apiConfig: { modelId: 'jimeng-cli-upscale', baseUrl: '', apiKey: '' } };
    m.query.mockResolvedValue({ status: 'succeeded', urls: ['https://official/upscale.png'] });
    m.image.mockResolvedValue({ usedOss: mode === 'oss', primaryDisplayUrl: 'blob:preview',
        displayUrls: ['blob:preview'], remoteUrls: ['https://oss/upscale.png'], contentAssetId: mode === 'oss' ? undefined : 'history', generatedImages: [],
        ...(mode === 'oss' ? { ossPack: { remoteUrls: ['https://oss/upscale.png'], displayUrls: ['blob:preview'], ossSettings: { _globalOssUrlOnly: true } } } : {}),
    });
    const upscaleNode = { ...source, type: 'topaz-upscale' as const,
        settings: { ...source.settings, imageEnhanceProvider: 'jimeng-cli', jimengUpscaleResolution: '8K', jimengPending: true } };
    const history = state([upscaleItem]), nodes = state([upscaleNode]);
    await refreshJimengCliHistory(upscaleItem, history.set, nodes.set, []);
    expect(nodes.get()[0]).toMatchObject({ type: 'topaz-upscale', content: 'blob:preview', isGenerating: false,
        settings: { imageEnhanceProvider: 'jimeng-cli', jimengUpscaleResolution: '8K', jimengPending: false } });
    expect(history.get()[0].status).toBe('completed');
    expect(m.download).toHaveBeenCalledTimes(mode === 'oss' ? 0 : 1);
});

it.each(['local', 'oss'])('restores CLI video upscale playback into the existing enhancement node in %s mode', async mode => {
    const saved = { ...item, apiConfig: { modelId: 'jimeng-cli-video-upscale', baseUrl: '', apiKey: '' } };
    m.oss.mockResolvedValue(mode === 'oss' ? { remoteUrls: ['https://oss/upscaled.mp4'], displayUrls: ['https://oss/poster.jpg'], ossSettings: { _globalOssUrlOnly: true } } : null);
    m.asset.mockResolvedValue('blob:upscaled-video');
    const upscaleNode = { ...source, type: 'topaz-upscale' as const, settings: { ...source.settings, superResMode: 'video', videoEnhanceProvider: 'jimeng-cli', videoResolution: '4K', jimengPending: true } };
    const history = state([saved]), nodes = state([upscaleNode]);
    await refreshJimengCliHistory(saved, history.set, nodes.set, []);
    const playback = mode === 'oss' ? 'https://oss/upscaled.mp4' : 'blob:upscaled-video';
    expect(nodes.get()[0]).toMatchObject({ type: 'topaz-upscale', previewType: 'video', selectedPreviewVideo: playback, isGenerating: false,
        settings: { videoEnhanceProvider: 'jimeng-cli', videoResolution: '4K', jimengPending: false, generatedImages: [{ fullUrl: playback }] } });
    expect(nodes.get()[0].settings?._localVideoPlaybackUrl).toBe(mode === 'oss' ? undefined : playback);
    expect(history.get()[0].status).toBe('completed');
    expect(m.query).toHaveBeenCalledWith('remote', 'video');
    expect(m.download).toHaveBeenCalledTimes(mode === 'oss' ? 0 : 1);
});
