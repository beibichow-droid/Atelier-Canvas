import { describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
    buildCodexOssCanvasCompletion,
    CODEX_IMAGE_API_CONFIG,
    CODEX_IMAGE_MODEL_ID,
    CODEX_IMAGE_RESULT_MARKER,
    generateCodexImageForCanvas,
    insertCodexImageInModelList,
    parseCodexImageWorkerResult,
    resolveCodexCanvasBackgroundRequest,
    resolveCodexCanvasSizeRequest,
} from '../codexCanvasGeneration';
import { clearCodexLocalAssetSettings, isCodexOssBridgeResult } from '../codexImageBridge';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

describe('codex canvas generation bridge', () => {
    it('records a readable failure without an unhandled rejection and preserves retry inputs', async () => {
        const rawError = JSON.stringify({ type: 'error', status: 400, error: {
            message: "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.",
        } });
        vi.mocked(invoke).mockResolvedValue({ ok: false, stdout: `${CODEX_IMAGE_RESULT_MARKER}${JSON.stringify({ ok: false, error: rawError })}` });
        const node = { id: 'image', type: 'gen-image', prompt: '保留角色', content: 'previous-image',
            settings: { model: CODEX_IMAGE_MODEL_ID, gptImage2Resolution: '2k', gptImage2AspectRatio: '16:9' } } as CanvasNode;
        const updateNode = vi.fn();
        let history: HistoryItem[] = [];
        const setHistory = vi.fn((update: React.SetStateAction<HistoryItem[]>) => {
            history = typeof update === 'function' ? update(history) : update;
        });
        const params = { node, updateNode, setHistory, generateId: () => 'failed-image',
            getConnectedInputImages: () => ['C:/references/cat.png'] };

        await expect(generateCodexImageForCanvas(params)).resolves.toBeUndefined();
        expect(updateNode.mock.calls.at(-1)?.[1]).toMatchObject({
            isGenerating: false, errorMsg: expect.stringContaining('模型'),
            settings: { isGenerating: false, progress: 0, codexStatus: '生成失败' },
        });
        expect(history[0]).toMatchObject({ status: 'failed', prompt: '保留角色' });
        expect(history[0].errorMsg).not.toContain('{');
        expect(node.content).toBe('previous-image');
        expect(node.prompt).toBe('保留角色');
        expect(invoke).toHaveBeenLastCalledWith('run_codex_image_generation', expect.objectContaining({
            request: expect.objectContaining({ prompt: '保留角色', references: ['C:/references/cat.png'], ratio: '16:9' }),
        }));

        vi.mocked(invoke).mockRejectedValueOnce(new Error('连接已关闭'));
        await expect(generateCodexImageForCanvas({ ...params, generateId: () => 'retry-image' })).resolves.toBeUndefined();
        expect(history.map(item => item.id)).toEqual(['retry-image', 'failed-image']);
        expect(history.every(item => item.status === 'failed')).toBe(true);

        vi.mocked(invoke).mockResolvedValueOnce({ ok: false, timedOut: true, stdout: '' });
        await expect(generateCodexImageForCanvas({ ...params, generateId: () => 'timeout-image' })).resolves.toBeUndefined();
        expect(history[0]).toMatchObject({ status: 'failed', errorMsg: expect.stringContaining('超时') });
    });

    it('parses the final marked worker result even when the SDK wrote logs first', () => {
        const stdout = [
            'codex sdk log',
            `${CODEX_IMAGE_RESULT_MARKER}${JSON.stringify({ ok: true, imagePath: 'C:\\tmp\\image.png', threadId: 'thread-1' })}`,
            '',
        ].join('\n');
        expect(parseCodexImageWorkerResult(stdout)).toEqual({
            ok: true,
            imagePath: 'C:\\tmp\\image.png',
            threadId: 'thread-1',
        });
    });

    it('rejects output without a result marker', () => {
        expect(() => parseCodexImageWorkerResult('plain output')).toThrow('没有返回可识别');
    });

    it('does not expose unsupported resolution tiers for Codex', () => {
        expect(CODEX_IMAGE_API_CONFIG.resolutions).toEqual(['Auto']);
    });

    it('sends the selected GPT-style ratio and size target to Codex', () => {
        expect(
            resolveCodexCanvasSizeRequest({
                ratio: '2048x1152',
                gptImage2AspectRatio: '16:9',
                gptImage2Resolution: '2k',
            }),
        ).toEqual({ ratio: '16:9', resolution: '2K', storedResolution: '2k' });
    });

    it('sends a custom WxH selection as the size target', () => {
        expect(
            resolveCodexCanvasSizeRequest({
                ratio: '3840x2160',
                gptImage2AspectRatio: '16:9',
                gptImage2Resolution: 'custom',
                gptImage2CustomSize: '3840x2160',
            }),
        ).toEqual({ ratio: '16:9', resolution: '3840x2160', storedResolution: 'custom' });
    });

    it('sends the transparent-background selection to Codex', () => {
        expect(resolveCodexCanvasBackgroundRequest({ gptImageBackground: 'transparent' })).toBe(
            'transparent',
        );
        expect(resolveCodexCanvasBackgroundRequest({})).toBe('auto');
    });

    it('places Codex after the GPT Image group in the painting model list', () => {
        const configs = [
            { id: 'nano-banana', provider: 'Nano Banana', modelName: 'nano-banana', type: 'Image', key: '', url: '' },
            { id: 'gpt-image', provider: 'GPT-4o Image', modelName: 'gpt-4o-image', type: 'Image', key: '', url: '' },
            { id: 'gpt-image-1.5', provider: 'GPT Image 1.5', modelName: 'gpt-image-1.5', type: 'Image', key: '', url: '' },
            { id: 'gpt-image-2', provider: 'GPT Image 2', modelName: 'gpt-image-2', type: 'Image', key: '', url: '' },
            { id: 'gpt-image-2-all', provider: 'GPT Image -All', modelName: 'gpt-image-2-all', type: 'Image', key: '', url: '' },
            { id: 'flux-kontext', provider: 'Flux Kontext', modelName: 'flux-kontext-pro', type: 'Image', key: '', url: '' },
        ] as ApiConfig[];

        expect(insertCodexImageInModelList(configs).map((config) => config.id)).toEqual([
            'nano-banana',
            'gpt-image',
            'gpt-image-1.5',
            'gpt-image-2',
            'gpt-image-2-all',
            CODEX_IMAGE_MODEL_ID,
            'flux-kontext',
        ]);
    });

    it('moves a prepended Codex entry into the GPT Image group', () => {
        const configs = [CODEX_IMAGE_API_CONFIG, { id: 'gpt-image-2-all', provider: 'GPT Image -All', modelName: 'gpt-image-2-all', type: 'Image', key: '', url: '' }] as ApiConfig[];
        expect(insertCodexImageInModelList(configs).map((config) => config.id)).toEqual([
            'gpt-image-2-all',
            CODEX_IMAGE_MODEL_ID,
        ]);
    });

    it('writes Codex OSS completion as URL-only history without a local asset id', () => {
        const original =
            'https://qiaodoumayijiang.online/canvas-materials/images/codex-result.png';
        const thumbnail =
            'https://qiaodoumayijiang.online/canvas-materials/thumbnails/codex-result-list.webp';
        const { nodeUpdates, historyPatch } = buildCodexOssCanvasCompletion({
            settings: {
                _assetId: 'stale-local',
                _contentAssetId: 'stale-local',
                _localCacheAssetId: 'stale-local',
            },
            ossPack: {
                displayUrls: [thumbnail],
                remoteUrls: [original],
                generatedImages: [
                    { id: 'task_0', thumbUrl: thumbnail, fullUrl: original, createdAt: 1 },
                ],
                ossSettings: {
                    _ossUrlOnlyMode: true,
                    _ossRemoteUrl: original,
                    _ossThumbnailUrl: thumbnail,
                },
            },
            ratio: '1:1',
            storedResolution: '2k',
            background: 'auto',
            worker: { threadId: 'thread-oss' },
            startedAt: Date.now() - 1000,
        });

        expect(nodeUpdates._contentAssetId).toBeUndefined();
        expect(nodeUpdates.content).toBe(thumbnail);
        expect((nodeUpdates.settings as Record<string, unknown>)._ossUrlOnlyMode).toBe(true);
        expect((nodeUpdates.settings as Record<string, unknown>)._globalOssUrlOnly).toBe(true);
        expect((nodeUpdates.settings as Record<string, unknown>)._assetId).toBeUndefined();
        expect((nodeUpdates.settings as Record<string, unknown>)._localCacheAssetId).toBeUndefined();
        expect(historyPatch._globalOssUrlOnly).toBe(true);
        expect(historyPatch.ossUploaded).toBe(true);
        expect(historyPatch._assetId).toBeUndefined();
        expect(historyPatch._ossRemoteUrl).toBe(original);
        expect(String(historyPatch.url)).not.toMatch(/^blob:/);
        expect(historyPatch.remoteTaskId).toBe('thread-oss');
    });

    it('treats OSS bridge results as cloud even when leftover local asset ids are present', () => {
        const remote = 'https://qiaodoumayijiang.online/canvas-materials/images/codex.png';
        const display = 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/codex.webp';
        expect(
            isCodexOssBridgeResult({
                content: display,
                settings: {
                    _ossUrlOnlyMode: true,
                    _ossRemoteUrl: remote,
                    _assetId: 'leftover',
                    _localCacheAssetId: 'leftover',
                },
            }),
        ).toBe(true);

        const cleared = clearCodexLocalAssetSettings({
            _assetId: 'leftover',
            _contentAssetId: 'leftover',
            _localCacheAssetId: 'leftover',
            _ossRemoteUrl: remote,
        });
        expect(cleared._assetId).toBeUndefined();
        expect(cleared._contentAssetId).toBeUndefined();
        expect(cleared._localCacheAssetId).toBeUndefined();
        expect(cleared._globalOssUrlOnly).toBe(true);
        expect(cleared._ossUrlOnlyMode).toBe(true);
        expect(cleared._ossRemoteUrl).toBe(remote);
    });

});
