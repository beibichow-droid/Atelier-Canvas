import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    assertResolvedSdolsImageNotAssetUri,
    createSeedanceArkMaterialIo,
    isSeedanceAssetUri,
    normalizeSeedanceAssetUri,
    planSdolsAssetUriInline,
    planSeedanceAudioOssResolve,
    planSeedanceVideoMaterialResolve,
    readSeedanceKlingUploadConfig,
    seedanceRefVideoFileMeta,
    shouldPassthroughSeedanceMaterialUrl,
    shouldRehostSeedanceVideoToGateway,
} from './seedanceArkMaterialIo';

it('plans asset:// / video / audio I/O without generate()', () => {
    expect(normalizeSeedanceAssetUri('Asset://abc')).toBe('asset://abc');
    expect(isSeedanceAssetUri('asset://abc')).toBe(true);
    expect(planSdolsAssetUriInline('', 'http://x')).toEqual({ kind: 'empty' });
    expect(planSdolsAssetUriInline('https://cdn.invalid/a.png')).toEqual({
        kind: 'pass',
        url: 'https://cdn.invalid/a.png',
    });
    expect(planSdolsAssetUriInline('asset://x', 'asset://y').kind).toBe('error');
    expect(planSdolsAssetUriInline('Asset://x', 'blob:1')).toEqual({
        kind: 'resolve-fallback',
        fallbackUrl: 'blob:1',
    });
    expect(() => assertResolvedSdolsImageNotAssetUri('asset://still')).toThrow(/仍解析为 asset:\/\//);
    expect(planSeedanceVideoMaterialResolve('https://v.invalid/a.mp4')).toBe('http');
    expect(planSeedanceVideoMaterialResolve('data:video/mp4,aaa')).toBe('upload-local');
    expect(planSeedanceVideoMaterialResolve('content_ref:1')).toBe('upload-local');
    expect(planSeedanceVideoMaterialResolve('local-file')).toBe('passthrough');
    expect(shouldRehostSeedanceVideoToGateway('https://custom.invalid/a.mp4', false)).toBe(true);
    expect(shouldRehostSeedanceVideoToGateway('https://tos.invalid/a.mp4', true)).toBe(false);
    expect(planSeedanceAudioOssResolve('https://cdn.invalid/a.mp3', true, false)).toBe('oss-rehost');
    expect(planSeedanceAudioOssResolve('https://oss.invalid/a.mp3', true, true)).toBe('keep');
    expect(planSeedanceAudioOssResolve('blob:1', true, false)).toBe('oss-rehost');
    expect(planSeedanceAudioOssResolve('blob:1', false, false)).toBe('keep');
    expect(shouldPassthroughSeedanceMaterialUrl('data:image/png;base64,x')).toBe(true);
    expect(seedanceRefVideoFileMeta('video/mp4')).toEqual({
        ext: 'mp4',
        fileName: 'seedance-ref-video.mp4',
    });
    expect(seedanceRefVideoFileMeta('video/x-mov')).toEqual({
        ext: 'mov',
        fileName: 'seedance-ref-video.mov',
    });
    expect(seedanceRefVideoFileMeta('video/webm')).toEqual({
        ext: 'webm',
        fileName: 'seedance-ref-video.webm',
    });
    expect('generate' in planSdolsAssetUriInline('https://x')).toBe(false);
});

it('reads kling upload config without touching generate()', () => {
    expect(readSeedanceKlingUploadConfig({
        configsJson: JSON.stringify([{ id: 'kling-o1', url: 'https://kling.invalid/', key: 'kling-key' }]),
        globalKey: 'global-key',
        baseUrl: 'https://gen.invalid',
        apiKey: 'task-key',
    })).toEqual({ base: 'https://kling.invalid', key: 'kling-key' });
    expect(readSeedanceKlingUploadConfig({
        configsJson: 'not-json',
        globalKey: '',
        baseUrl: 'https://gen.invalid',
        apiKey: 'task-key',
    })).toEqual({ base: 'https://gen.invalid', key: 'task-key' });
});

it('resolves and ensures through injected I/O, never writes nodes', async () => {
    const io = createSeedanceArkMaterialIo({
        currentModel: 'seedance-1.5-pro',
        useOssForApi: false,
        baseUrl: 'https://gen.invalid',
        apiKey: 'task-key',
        fetchWithTauriProxy: async () => new Response('nope', { status: 500 }),
        getBlobFromUrl: async () => new Blob(['x'], { type: 'image/png' }),
        blobToDataURL: async () => 'data:image/png;base64,eA==',
        resizeBlobForApi: async (blob) => blob,
        resizeDisplayUrlForApi: async () => new Blob(['x'], { type: 'image/jpeg' }),
        buildGenApiResolveForRefUrl: () => ({}),
        isVolcAccessiblePublicUrl: (url) => url.includes('tos.invalid'),
        resolveReferenceVideoHttpUrl: async (url) => url,
        promptPublicVideoUrlAfterUploadFailed: async () => {
            throw new Error('should not prompt');
        },
        isOssPublicHttpUrl: () => false,
        normalizeOssPublicHttpUrl: (url) => String(url || ''),
        readStorageItem: () => null,
    });

    expect(await io.resolveSeedanceMaterialUrl('Asset://abc', 'image')).toBe('asset://abc');
    expect(await io.resolveSeedanceMaterialUrl('https://cdn.invalid/a.png', 'image')).toBe('https://cdn.invalid/a.png');
    expect(await io.resolveSeedanceMaterialUrl('https://tos.invalid/a.mp4', 'video')).toBe('https://tos.invalid/a.mp4');
    expect(await io.ensureSdolsArkImageUrlIfNeeded('https://cdn.invalid/a.png', 'https://cdn.invalid/a.png'))
        .toBe('https://cdn.invalid/a.png');
    expect('updateNode' in io).toBe(false);
    expect('generate' in io).toBe(false);
});

it('sdols asset:// without readable fallback throws; http image falls back to original on fetch fail', async () => {
    const io = createSeedanceArkMaterialIo({
        currentModel: 'seedance-2.0-sdols',
        useOssForApi: false,
        baseUrl: 'https://gen.invalid',
        apiKey: 'task-key',
        fetchWithTauriProxy: async () => new Response('nope', { status: 500 }),
        getBlobFromUrl: async () => {
            throw new Error('fetch fail');
        },
        blobToDataURL: async () => 'data:image/png;base64,eA==',
        resizeBlobForApi: async (blob) => blob,
        resizeDisplayUrlForApi: async () => new Blob(['x'], { type: 'image/jpeg' }),
        buildGenApiResolveForRefUrl: () => ({}),
        isVolcAccessiblePublicUrl: () => false,
        resolveReferenceVideoHttpUrl: async (url) => url,
        promptPublicVideoUrlAfterUploadFailed: async () => {
            throw new Error('should not prompt');
        },
        isOssPublicHttpUrl: () => false,
        normalizeOssPublicHttpUrl: (url) => String(url || ''),
        readStorageItem: () => null,
    });

    await expect(io.ensureSdolsArkImageUrlIfNeeded('asset://x')).rejects.toThrow(/无法使用火山 asset:\/\//);
    expect(await io.ensureSdolsArkImageUrlIfNeeded('https://cdn.invalid/a.png'))
        .toBe('https://cdn.invalid/a.png');
});

it('useGeneration wires Seedance material I/O through the factory', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('createSeedanceArkMaterialIo');
    expect(source).not.toMatch(/const ensureSdolsArkImageUrlIfNeeded = async/);
    expect(source).not.toMatch(/const resolveSeedanceMaterialUrl = async/);
    expect(source).not.toMatch(/const postSeedanceMediaFileForArk = async/);
    expect(source).not.toMatch(/const getKlingUploadConfig = /);
});
