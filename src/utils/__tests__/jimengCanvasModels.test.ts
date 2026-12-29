import { expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, getDurationsForModel, getRatiosForModel, getResolutionsForModel, normalizeSeedanceUiResolution, supportsStartEndFrames } from '../../config/api.constants';
import { JIMENG_CANVAS_MODELS, RETIRED_JIMENG_CANVAS_VIDEO_MODEL_IDS, getJimengCanvasBackground, getJimengCanvasRecreateModel } from '../jimengCanvasModels';
import { resolveGenModelChannel, formatChannelModelLabel } from '../genModelChannel';
import { isJimengNativeExpandModel, PAINT_TOOL_JIMENG_CLI_MODEL_IDS } from '../paintToolModelIds';
import { isJimengCliImageModel, isJimengCliVideoModel, jimengCliModelVersion } from '../jimengCliUrl';
import { genModelSettingsPatch } from '../../components/nodes/genImageVideo/genModelSettingsPatch';
import { prepareJimengCliReferenceInput } from '../../services/jimengCliGeneration';
import type { CanvasNode } from '../../types';

it.each(JIMENG_CANVAS_MODELS)('exposes $model on the existing CLI channel with its official constraints', model => {
    expect(DEFAULT_API_CONFIGS.find(config => config.id === model.id)?.modelName).toBe(`canvas:${model.model}`);
    expect(resolveGenModelChannel(model.id)).toBe('jimengCli');
    expect(jimengCliModelVersion(model.id)).toBe(`canvas:${model.model}`);
    expect(isJimengCliImageModel(model.id)).toBe(model.type === 'Image');
    expect(isJimengCliVideoModel(model.id)).toBe(model.type === 'Video');
    expect(getRatiosForModel(model.id)).toEqual(model.ratios);
    expect(getResolutionsForModel(model.id)).toEqual(model.resolutions);
    if (model.type === 'Video') expect(getDurationsForModel(model.id)).toEqual(model.durations);
    expect(supportsStartEndFrames(model.id)).toBe(model.startEndFrames);
    expect(isJimengNativeExpandModel(model.id)).toBe(false);
    expect(PAINT_TOOL_JIMENG_CLI_MODEL_IDS).not.toContain(model.id);
    expect(formatChannelModelLabel(model.provider, 'jimengCli')).toBe(model.provider.replace(/^即梦 (CLI )?/, ''));
});

it('retains current video resolutions and clears incompatible saved image and video settings', () => {
    expect(normalizeSeedanceUiResolution('1080P', 'jimeng-cli-canvas-happyhorse-1.1')).toBe('1080P');
    expect(genModelSettingsPatch({ type: 'gen-image', settings: { resolution: '4K', ratio: 'Auto', prompt: 'keep' } } as CanvasNode,
        'jimeng-cli-canvas-aesthetic-v8.2')).toEqual({ resolution: '1K', ratio: '1:1' });
    expect(genModelSettingsPatch({ type: 'gen-video', settings: { duration: '30s', resolution: '480P', ratio: '16:9' } } as CanvasNode,
        'jimeng-cli-canvas-wan-3.0')).toEqual({ duration: '5s', resolution: '720P' });
});

it.each(RETIRED_JIMENG_CANVAS_VIDEO_MODEL_IDS)('keeps retired %s classified as CLI video without allowing a new submission', id => {
    expect(DEFAULT_API_CONFIGS.some(model => model.id === id)).toBe(false);
    expect(isJimengCliVideoModel(id)).toBe(true);
    expect(isJimengCliImageModel(id)).toBe(false);
    expect(() => jimengCliModelVersion(id)).toThrow('重新选择');
});

it.each([['jimeng-cli-canvas-image-n-3.0', 14], ['jimeng-cli-4.7', 6], ['jimeng-cli-5.0-pro', 10]] as const)('uses the i2i reference limit for %s rather than a different modes larger limit', (modelId, limit) => {
    const urls = Array.from({ length: limit }, (_, i) => `https://example.com/${i}.png`);
    const input = { node: { settings: {} } as CanvasNode, modelId, connectedUrls: urls, metadata: new Map(), prompt: `@${limit}` };
    expect(prepareJimengCliReferenceInput(input).images).toHaveLength(limit);
    expect(() => prepareJimengCliReferenceInput({ ...input, connectedUrls: [...urls, 'extra.png'] })).toThrow(`${limit} 张参考图`);
});

it('requires an image for Vidu Q4 and exposes new resolution, ratio and duration options', () => {
    expect(getResolutionsForModel('jimeng-cli-canvas-image-n-3.0')).toContain('8K');
    expect(getRatiosForModel('jimeng-cli-canvas-image-n-3.0')).toEqual(expect.arrayContaining(['1:4', '4:1', '1:8', '8:1']));
    expect(getResolutionsForModel('jimeng-cli-canvas-seedream-5.5')).toContain('3K');
    expect(getResolutionsForModel('jimeng-cli-canvas-seedance2.6')).toEqual(['720P', '1080P', '4K']);
    expect(getResolutionsForModel('jimeng-cli-canvas-seedance2.6-flash')).toEqual(['480P', '720P', '1080P']);
    expect(getDurationsForModel('jimeng-cli-canvas-seedance2.6')).toContain('30s');
    expect(getDurationsForModel('jimeng-cli-canvas-pixverse-v7')).toContain('60s');
    expect(getResolutionsForModel('jimeng-cli-canvas-happywan-prime')).toEqual(['480P', '720P', '1080P', '4K']);
    expect(getJimengCanvasBackground('jimeng-cli-canvas-seedream-5.5', 'transparent')).toBe('transparent');
    expect(getJimengCanvasBackground('jimeng-cli-canvas-image-n-3.0', 'opaque')).toBe('opaque');
    expect(getJimengCanvasBackground('jimeng-cli-4.7', 'transparent')).toBeUndefined();
    expect(getJimengCanvasBackground('jimeng-cli-canvas-seedream-5.5', 'invalid')).toBeUndefined();
    expect(getJimengCanvasRecreateModel('dreamina_seedance_45_pro_recast')?.subModes).toContain('creative_recast');
    expect(getJimengCanvasRecreateModel('dreamina_wan_30_recast')?.maxImages).toBe(10);
    const input = { node: { settings: {} } as CanvasNode, modelId: 'jimeng-cli-canvas-vidu-q4', metadata: new Map(), prompt: '' };
    expect(() => prepareJimengCliReferenceInput({ ...input, connectedUrls: [] })).toThrow('参考图');
    expect(prepareJimengCliReferenceInput({ ...input, connectedUrls: ['a.png', 'b.wav'] }).images).toHaveLength(1);
});

it('allows twenty aesthetic references in their visible order and rejects unsupported media', () => {
    const urls = Array.from({ length: 20 }, (_, i) => `https://example.com/${i}.png`);
    const input = { node: { settings: {} } as CanvasNode, modelId: 'jimeng-cli-canvas-aesthetic-v8.2',
        connectedUrls: urls, metadata: new Map(), prompt: '@20' };
    const result = prepareJimengCliReferenceInput(input);
    expect(result.images.map(ref => ref.url)).toEqual(urls);
    expect(result.prompt).toBe('图片20');
    expect(() => prepareJimengCliReferenceInput({ ...input, connectedUrls: [...urls, 'extra.png'] })).toThrow('20 张参考图');
    expect(() => prepareJimengCliReferenceInput({ ...input, modelId: 'jimeng-cli-canvas-happyhorse-1.1', connectedUrls: ['ref.mp4'], prompt: '' })).toThrow('0 段视频');
});
