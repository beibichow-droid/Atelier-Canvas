import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    stabilizeCanvasAgentReferenceUrls,
    type CanvasAgentReferenceAssetRuntime,
} from '../canvasAgent/canvasAgentReferenceAssets';

function node(overrides: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'ref-node',
        type: 'preview',
        nodeName: '角色 A / 正面',
        x: 0,
        y: 0,
        width: 220,
        height: 220,
        settings: { _assetId: 'asset-1' },
        ...overrides,
    };
}

function createRuntime(
    overrides: Partial<CanvasAgentReferenceAssetRuntime> = {},
): CanvasAgentReferenceAssetRuntime {
    return {
        isLocalCacheMode: () => false,
        isGlobalOssEnabled: () => false,
        getAssetBlob: vi.fn(async () => new Blob(['image'])),
        uploadBlobUrl: vi.fn(async () => ({ remoteUrl: 'https://oss.test/ref.png' })),
        createObjectUrl: vi.fn(() => 'blob:temporary'),
        revokeObjectUrl: vi.fn(),
        warn: vi.fn(),
        ...overrides,
    };
}

describe('canvas agent reference assets', () => {
    it('uses a local asset token in local-cache mode', async () => {
        const runtime = createRuntime({ isLocalCacheMode: () => true });
        const result = await stabilizeCanvasAgentReferenceUrls(node(), [], runtime);

        expect(result).toEqual(['local-asset://asset-1']);
        expect(runtime.getAssetBlob).not.toHaveBeenCalled();
    });

    it('uploads an asset-only reference in OSS mode and always revokes the blob URL', async () => {
        const runtime = createRuntime({ isGlobalOssEnabled: () => true });
        const result = await stabilizeCanvasAgentReferenceUrls(node(), [], runtime);

        expect(result).toEqual(['https://oss.test/ref.png']);
        expect(runtime.getAssetBlob).toHaveBeenCalledWith('asset-1');
        expect(runtime.uploadBlobUrl).toHaveBeenCalledWith(
            'blob:temporary',
            '角色_A_正面.png',
        );
        expect(runtime.revokeObjectUrl).toHaveBeenCalledWith('blob:temporary');
    });

    it('keeps an existing URL without re-uploading and falls back after upload failure', async () => {
        const existingRuntime = createRuntime({ isGlobalOssEnabled: () => true });
        await expect(
            stabilizeCanvasAgentReferenceUrls(
                node({ content: 'https://images.test/existing.png' }),
                [],
                existingRuntime,
            ),
        ).resolves.toEqual(['https://images.test/existing.png']);
        expect(existingRuntime.getAssetBlob).not.toHaveBeenCalled();

        const failingRuntime = createRuntime({
            isGlobalOssEnabled: () => true,
            uploadBlobUrl: vi.fn(async () => {
                throw new Error('upload failed');
            }),
        });
        await expect(
            stabilizeCanvasAgentReferenceUrls(
                node(),
                ['https://images.test/fallback.png'],
                failingRuntime,
            ),
        ).resolves.toEqual(['https://images.test/fallback.png']);
        expect(failingRuntime.revokeObjectUrl).toHaveBeenCalledWith('blob:temporary');
        expect(failingRuntime.warn).toHaveBeenCalledOnce();
    });
});
