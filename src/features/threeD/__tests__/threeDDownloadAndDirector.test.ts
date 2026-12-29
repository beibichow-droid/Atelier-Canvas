import { describe, expect, it, vi } from 'vitest';
import { buildThreeDDownloadBlob, collectThreeDDownloadFiles } from '../downloadThreeDModel';
import { getCenteredAspectRect, pickThreeDDisplayImageUrl } from '../threeDDisplay';
import { buildHistoryThreeDInputDrop } from '../threeDInputDrop';
import { createDirectorSceneWithImportedModel, resolveThreeDImportUrl } from '../importThreeDToDirector';
import { glbUrl } from '../threeDModel';

describe('3D download and director import', () => {
    it('exports a signed GLB without decoding binary bytes as text', async () => {
        const url = 'https://cdn.example/mesh.glb?Signature=a%2Bb%3D';
        const bytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0, 0xff, 0x80]);
        const invoke = vi.fn().mockResolvedValue(bytes.buffer);
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('CORS')));
        try {
            const { blob } = await buildThreeDDownloadBlob({ source_url: url, source_format: 'glb' });
            expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
            expect(invoke.mock.calls[0].slice(0, 2)).toEqual(['download_file_bypass_cors', { url }]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('packs the mesh plus extra maps into download files', () => {
        const files = collectThreeDDownloadFiles({
            source_url: 'https://cdn.example/model.glb',
            source_format: 'glb',
            lod_assets: [
                { format: 'obj', level: 'model.obj', url: 'https://cdn.example/model.obj' },
                { format: 'texture-1', level: 'albedo.png', url: 'https://cdn.example/albedo.png' },
            ],
        });
        expect(files.map((item) => item.url)).toEqual([
            'https://cdn.example/model.glb',
            'https://cdn.example/model.obj',
            'https://cdn.example/albedo.png',
        ]);
    });

    it('prefers extensionless Fal GLB for preview and director import', () => {
        const meta = {
            source_url: 'https://v3.fal.media/files/elephant/abc123',
            source_format: 'glb' as const,
        };
        expect(glbUrl(meta)).toBe(meta.source_url);
        expect(resolveThreeDImportUrl(meta)).toBe(meta.source_url);
    });

    it('builds a director scene that keeps the imported model URL', () => {
        const scene = createDirectorSceneWithImportedModel({
            modelUrl: 'https://cdn.example/ship.glb',
            name: '飞船',
        });
        expect(scene.version).toBe(1);
        const prop = scene.objects.find((item) => item.kind === 'prop');
        expect(prop).toMatchObject({ kind: 'prop', name: '飞船', modelUrl: 'https://cdn.example/ship.glb' });
        expect(scene.objects.some((item) => item.kind === 'camera')).toBe(true);
    });

    it('keeps a centered aspect-ratio frame for the viewfinder', () => {
        const rect = getCenteredAspectRect(1600, 900, 16 / 9, 0.1);
        expect(rect.width / rect.height).toBeCloseTo(16 / 9, 5);
        expect(rect.x).toBeGreaterThan(0);
        expect(rect.y).toBeGreaterThan(0);
    });

    it('prefers the stored OSS thumbnail for node display', () => {
        expect(
            pickThreeDDisplayImageUrl({
                node: {
                    thumbnailUrl: 'https://v3.fal.media/files/thumb.png',
                    settings: { _ossThumbnailUrl: 'https://example.oss-cn-hangzhou.aliyuncs.com/3d-thumb.png' },
                },
                meta: { src_thumbnail_url: 'https://v3.fal.media/files/thumb.png' },
            }),
        ).toBe('https://example.oss-cn-hangzhou.aliyuncs.com/3d-thumb.png');
    });

    it('builds an upload-node drop from a 3D history item', () => {
        const drop = buildHistoryThreeDInputDrop({
            id: 'h1',
            type: '3d',
            url: 'https://cdn.example/model.glb',
            thumbnailUrl: 'https://cdn.example/cover.png',
            prompt: '飞船',
            threeDFormat: 'glb',
        } as import('../../../types').HistoryItem);
        expect(drop?.mediaType).toBe('3d');
        expect(drop?.content).toBe('https://cdn.example/cover.png');
        expect(drop?.settings.mediaType).toBe('3d');
    });
});
