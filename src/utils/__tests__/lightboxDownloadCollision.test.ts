import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { exists } from '@tauri-apps/plugin-fs';
import { generateLightboxDownloadFileName, generateNodeDownloadFileName } from '../downloadFileName';
import { downloadBlobToUserFolder, downloadLightboxToUserFolder, trySaveHttpUrlToUserDownloadFolder } from '../lightboxDownload';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { downloadWithFallback } from '../tauriDownloader';
import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';

vi.mock('@tauri-apps/api/path', () => ({ join, documentDir: () => tmpdir() }));
vi.mock('@tauri-apps/plugin-fs', async () => {
    const fs = await import('node:fs/promises');
    return {
        exists: vi.fn(async (path: string) => fs.stat(path).then(() => true, () => false)),
        mkdir: fs.mkdir,
        copyFile: fs.copyFile,
        remove: fs.unlink,
        writeFile: (path: string, bytes: Uint8Array, options?: { createNew?: boolean }) =>
            fs.writeFile(path, bytes, { flag: options?.createNew ? 'wx' : 'w' }),
    };
});
vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(async (_command: string, { args }: { args: { items: { url: string; path: string }[] } }) => {
        for (const item of args.items) await writeFile(item.path, 'remote');
        return { succeeded: args.items.map(item => ({ ...item, bytes: 6 })), failed: [] };
    }),
}));
vi.mock('../tauriProxy', () => ({ isTauriEnvironment: () => true }));
vi.mock('../tauriDownloader', () => ({
    downloadWithFallback: vi.fn(async () => new Blob(['new image'], { type: 'image/png' })),
}));
vi.mock('../../hooks/useCacheDirectory', () => ({
    localCacheManager: { ensureRestored: vi.fn(async () => {}), isAvailable: () => false },
}));
vi.mock('../historyLocalAssetResolve', () => ({ isThumbnailAssetId: () => false }));

let folder: string;
beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'harness-download-'));
    const storage = { getItem: (key: string) => key === 'qiaodoumayi_download_directory' ? folder : null };
    vi.stubGlobal('window', { localStorage: storage });
    vi.stubGlobal('localStorage', storage);
});
afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(folder, { recursive: true, force: true });
});

describe('Harness lightbox download names', () => {
    it('downloads remote video without player metadata or loading the complete file into a Blob', async () => {
        const blobCalls = vi.mocked(downloadWithFallback).mock.calls.length;
        const result = await downloadLightboxToUserFolder('https://cdn.example/large.mp4', 'video', 'video');
        expect(result).toMatchObject({ ok: true, filename: 'video.mp4' });
        expect(await readFile(join(folder, 'video.mp4'), 'utf8')).toBe('remote');
        expect(vi.mocked(downloadWithFallback).mock.calls.length).toBe(blobCalls);
    });
    it('uses the canvas naming rule for different images from the same model', async () => {
        const title = 'GPT Image 2.5 Pro - Fal';
        for (const name of ['result-a', 'result-b']) {
            const url = `https://cdn.example/images/${name}.png?token=not-a-filename`;
            expect(await generateLightboxDownloadFileName({ title, type: 'image', originalUrl: url }, title, 'blob:preview'))
                .toBe(await generateNodeDownloadFileName({ nodeName: title }, 0, undefined, 'png', url));
        }
    });
    it('keeps local and inline results distinct and preserves the original format', async () => {
        expect(await generateLightboxDownloadFileName({ title: '模型', type: 'image', _assetId: 'asset-a', url: 'local-asset://asset-a' }, '模型', 'blob:preview')).toBe('模型_asset-a.png');
        expect(await generateLightboxDownloadFileName({ title: '模型', type: 'image', id: 'job:2', url: 'data:image/png;base64,AA==' }, '模型', 'blob:preview')).toBe('模型_job_2.png');
        expect(await generateLightboxDownloadFileName({ title: '作品.jpg', type: 'image', originalUrl: 'https://cdn.example/original.jpg' }, '作品.jpg', 'blob:preview')).toBe('作品_original.jpg');
        expect(await generateLightboxDownloadFileName({ type: 'image' }, '原图.png', 'blob:preview')).toBe('原图.png');
    });
});

describe('downloads never overwrite existing files', () => {
    it('saves a two-layer PSD in the configured download folder without overwriting a previous export', async () => {
        const original = new Uint8ClampedArray([30, 60, 90, 255]);
        const patch = new Uint8ClampedArray([210, 100, 50, 255]);
        const blob = encodeLayeredPsd(1, 1, [
            { name: '原图', pixels: original, opacity: 1, visible: true },
            { name: '重绘覆盖', pixels: patch, opacity: 1, visible: true },
        ], patch);
        const name = await generateNodeDownloadFileName({ nodeName: '无缝拼回' }, 0, undefined, 'psd');
        await writeFile(join(folder, name), 'previous PSD');
        const result = await downloadBlobToUserFolder(blob, name, 'image');
        expect(result).toMatchObject({ ok: true, filename: '无缝拼回 (1).psd', path: join(folder, '无缝拼回 (1).psd') });
        expect(await readFile(join(folder, name), 'utf8')).toBe('previous PSD');
        const bytes = await readFile(join(folder, '无缝拼回 (1).psd'));
        expect(bytes.equals(Buffer.from(await blob.arrayBuffer()))).toBe(true);
        expect(bytes.subarray(0, 4).toString()).toBe('8BPS');
        expect(bytes.readInt16BE(42)).toBe(-2);
    });
    it('reports an inaccessible configured folder instead of silently downloading elsewhere', async () => {
        vi.mocked(exists).mockRejectedValueOnce(new Error('下载目录暂不可用'));
        expect(await downloadBlobToUserFolder(new Blob(['pixels']), 'pattern.png', 'image')).toEqual({ ok: false, error: '下载目录暂不可用' });
        expect(await readdir(folder)).toEqual([]);
    });
    it('writes generated PNG and SVG bytes to the configured directory without restoring the canvas cache', async () => {
        const restores = vi.mocked(localCacheManager.ensureRestored).mock.calls.length;
        for (const format of ['png', 'svg']) {
            const content = format === 'svg' ? '<svg width="1200" height="800"/>' : 'generated png bytes';
            const result = await downloadBlobToUserFolder(new Blob([content], { type: format === 'svg' ? 'image/svg+xml' : 'image/png' }), `图案.${format}`, 'image');
            expect(result).toMatchObject({ ok: true, path: join(folder, `图案.${format}`), hint: `已保存到「${folder}」` });
            expect(await readFile(join(folder, `图案.${format}`), 'utf8')).toBe(content);
        }
        expect(vi.mocked(localCacheManager.ensureRestored).mock.calls.length).toBe(restores);
        expect(await downloadBlobToUserFolder(new Blob(), 'empty.png', 'image')).toEqual({ ok: false, error: '文件为空' });
        expect(await readdir(folder)).not.toContain('empty.png');
    });
    it('preserves an existing image during simultaneous and repeated downloads', async () => {
        await writeFile(join(folder, 'same.png'), 'previous image');
        const results = await Promise.all(Array.from({ length: 3 }, () => downloadLightboxToUserFolder('https://cdn.example/a.png', 'same.png', 'image')));
        expect(results.every(result => result.ok)).toBe(true);
        expect(new Set(results.map(result => result.ok && result.filename)).size).toBe(3);
        expect(await readFile(join(folder, 'same.png'), 'utf8')).toBe('previous image');
        expect((await readdir(folder)).sort()).toEqual(['same (1).png', 'same (2).png', 'same (3).png', 'same.png']);
        for (const result of results) {
            if (!result.ok) throw new Error(result.error);
            expect(basename(result.path!)).toBe(result.filename);
            expect(await readFile(result.path!, 'utf8')).toBe('new image');
        }
    });
    it('preserves local originals when the cache and download directories coincide', async () => {
        const source = join(folder, 'cached.png');
        await writeFile(source, 'original pixels');
        const result = await downloadLightboxToUserFolder(`http://asset.localhost/${encodeURIComponent(source)}`, 'cached.png', 'image');
        expect(result).toMatchObject({ ok: true, filename: 'cached (1).png' });
        expect(await readFile(source, 'utf8')).toBe('original pixels');
        expect(await readFile(join(folder, 'cached (1).png'), 'utf8')).toBe('original pixels');
    });
    it('also protects files written by the native remote downloader', async () => {
        await writeFile(join(folder, 'remote.png'), 'previous');
        const result = await trySaveHttpUrlToUserDownloadFolder('https://cdn.example/a.png', 'remote.png');
        expect(result).toMatchObject({ filename: 'remote (1).png', bytes: 6 });
        expect(await readFile(join(folder, 'remote.png'), 'utf8')).toBe('previous');
        expect(await readFile(result!.path, 'utf8')).toBe('remote');
    });
    it('cleans up a failed download so retry can use its name without touching older files', async () => {
        await writeFile(join(folder, 'retry.png'), 'previous');
        vi.mocked(invoke).mockRejectedValueOnce(new Error('network failed'));
        await expect(trySaveHttpUrlToUserDownloadFolder('https://cdn.example/a.png', 'retry.png')).rejects.toThrow('network failed');
        expect(await readdir(folder)).toEqual(['retry.png']);
        expect(await readFile(join(folder, 'retry.png'), 'utf8')).toBe('previous');
        expect(await trySaveHttpUrlToUserDownloadFolder('https://cdn.example/a.png', 'retry.png')).toMatchObject({ filename: 'retry (1).png' });
    });
});
