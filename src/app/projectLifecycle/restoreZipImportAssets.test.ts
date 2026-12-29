import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { IMPORT_CANCELLED_MESSAGE, StaleProjectImport, isProjectImportAborted } from './projectImportRequest';
import { restoreZipHistoryMediaUrls, restoreZipImportAssets } from './restoreZipImportAssets';

const entry = (id: string, fileName = `${id}.png`) => ({
    assetId: id, fileName, mimeType: 'image/png', remoteUrl: `https://cdn.invalid/${id}`,
});

function ports(overrides: Partial<Parameters<typeof restoreZipImportAssets>[1]> = {}) {
    return {
        assertCurrent: vi.fn(),
        isCurrent: vi.fn(() => true),
        readFile: vi.fn(async (name: string) => new TextEncoder().encode(name).buffer),
        saveAsset: vi.fn(async () => {}),
        saveCache: vi.fn(async () => {}),
        progress: vi.fn(),
        ...overrides,
    };
}

describe('导入中止判定', () => {
    it('只把切项目和用户取消当成中止，普通读盘失败仍可回退', () => {
        expect(isProjectImportAborted(new StaleProjectImport('项目导入已失效'))).toBe(true);
        expect(isProjectImportAborted(new Error(IMPORT_CANCELLED_MESSAGE))).toBe(true);
        expect(isProjectImportAborted(new Error('copy failed'))).toBe(false);
        expect(isProjectImportAborted('操作已取消')).toBe(false);
    });
});

describe('ZIP 资源恢复中断', () => {
    it('切项目后不再读取后续条目，也不提交已读未写的资源', async () => {
        let current = true;
        const p = ports({
            assertCurrent: vi.fn(() => { if (!current) throw new StaleProjectImport('项目导入已失效'); }),
            readFile: vi.fn(async (name: string) => {
                if (name === 'b.png') current = false;
                return new TextEncoder().encode(name).buffer;
            }),
        });
        await expect(restoreZipImportAssets([entry('a'), entry('b'), entry('c')], p)).rejects.toBeInstanceOf(StaleProjectImport);
        expect(p.saveAsset).toHaveBeenCalledOnce();
        expect(p.saveAsset.mock.calls[0][0]).toBe('a');
        expect(p.readFile).toHaveBeenCalledTimes(2);
        expect(p.saveAsset).not.toHaveBeenCalledWith('b', expect.anything(), expect.anything());
    });
    it('单条损坏继续，缩略图不写入 assetStore', async () => {
        const p = ports({
            readFile: vi.fn(async (name: string) => name === 'bad.png' ? Promise.reject(new Error('corrupt')) : new TextEncoder().encode(name).buffer),
        });
        const restored = await restoreZipImportAssets([
            entry('preview_ok', 'ok.png'), entry('bad', 'bad.png'), entry('keep'),
        ], p);
        expect(restored).toBe(2);
        expect(p.saveAsset).toHaveBeenCalledOnce();
        expect(p.saveAsset.mock.calls[0][0]).toBe('keep');
        expect(p.saveCache).toHaveBeenCalledTimes(2);
    });
});

describe('ZIP 历史 URL 回填中断', () => {
    it('只填空槽，await 后失效则不写当前条也不扫后面的历史', async () => {
        let current = true;
        const resolve = vi.fn(async (id: string) => {
            if (id === 'late') current = false;
            return `blob:${id}`;
        });
        const history = [
            { url: 'keep', _assetId: 'old' },
            { url: '', _assetId: 'late', thumbnailUrl: '', _thumbnailAssetId: 'thumb' },
            { url: '', _assetId: 'next' },
        ];
        await expect(restoreZipHistoryMediaUrls(history, {
            assertCurrent: () => { if (!current) throw new StaleProjectImport('项目导入已失效'); },
            resolve,
        })).rejects.toBeInstanceOf(StaleProjectImport);
        expect(history[0].url).toBe('keep');
        expect(history[1].url).toBe('');
        expect(history[1].thumbnailUrl).toBe('');
        expect(history[2].url).toBe('');
        expect(resolve).toHaveBeenCalledWith('late');
        expect(resolve).not.toHaveBeenCalledWith('old');
        expect(resolve).not.toHaveBeenCalledWith('thumb');
        expect(resolve).not.toHaveBeenCalledWith('next');
    });
    it('回填主 URL、MJ 空槽、音频、原图和缩略图', async () => {
        const history = [{
            url: '', _assetId: 'main',
            mjImages: ['keep', ''], _mjAssetIds: ['skip', 'mj2'],
            audioUrl: '', _audioAssetId: 'audio',
            mjOriginalUrl: '', _mjOriginalAssetId: 'orig',
            thumbnailUrl: '', _thumbnailAssetId: 'thumb',
        }];
        await restoreZipHistoryMediaUrls(history, {
            assertCurrent: vi.fn(),
            resolve: async (id) => `blob:${id}`,
        });
        expect(history[0]).toMatchObject({
            url: 'blob:main', mjImages: ['keep', 'blob:mj2'],
            audioUrl: 'blob:audio', mjOriginalUrl: 'blob:orig', thumbnailUrl: 'blob:thumb',
        });
    });
});

describe('直拷/ZIP 取消边界隔离', () => {
    it('协议不写画布、不替换文档、不回滚已落盘文件', () => {
        const source = readFileSync(resolve(__dirname, 'restoreZipImportAssets.ts'), 'utf8');
        expect(source).not.toContain('document.replace');
        expect(source).not.toContain('commitProjectImport');
        expect(source).not.toContain('setNodes');
        expect(source).not.toContain("from '../../App'");
        expect(source).not.toContain('unlink');
        expect(source).not.toContain('removeAsset');
    });
    it('文件夹直拷失败不再把取消当成 Blob 回退', () => {
        const hook = readFileSync(resolve(__dirname, '../../hooks/useTauriCategorizedImport.ts'), 'utf8');
        expect(hook).toContain('isProjectImportAborted');
        expect(hook).toContain('IMPORT_CANCELLED_MESSAGE');
    });
    it('旧 ZIP 加载走恢复协议，单条 catch 不再吞掉切项目', () => {
        const load = readFileSync(resolve(__dirname, '../../hooks/useProjectIO.ts'), 'utf8');
        expect(load).toContain('restoreZipImportAssets');
        expect(load).toContain('restoreZipHistoryMediaUrls');
        expect(load).not.toContain('ZIP 资源恢复失败');
    });
    it('直拷批次返回后先闸一次，取消不再登记本批', () => {
        const hook = readFileSync(resolve(__dirname, '../../hooks/useTauriCategorizedImport.ts'), 'utf8');
        expect(hook).toMatch(/copy_local_files_batch[\s\S]{0,180}throwIfCancelled\(\)/);
    });
});
