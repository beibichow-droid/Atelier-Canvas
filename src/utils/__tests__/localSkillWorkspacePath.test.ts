import { describe, expect, it } from 'vitest';
import {
    isProtectedLocalSystemPath,
    isSkippedLocalSkillEntryName,
    isLocalSkillSkippedRelPath,
    parkLocalSkillGeneratedMarkdownRelPath,
    resolveInsideLocalSkillRoot,
    resolveLocalSkillClickTarget,
    sniffLocalSkillImageMime,
    toLocalSkillRelPath,
    readLocalSkillText,
} from '../localSkillWorkspace';
import { mimeForLocalSkillMedia } from '../localSkillAssetKinds';

describe('Local Skill path identity', () => {
    const root = 'C:/Users/test/Downloads/\u6587\u5b57/3';

    it('refuses raster image bytes before reading them into the text context', async () => {
        await expect(readLocalSkillText(root, 'frame.jpg', { coding: true })).rejects.toThrow('view_image');
    });

    it('keeps workspace files relative', () => {
        expect(toLocalSkillRelPath(root, `${root}/docs/test.md`)).toBe('docs/test.md');
    });

    it('preserves absolute paths outside the workspace', () => {
        const outside = 'D:/shared/\u6d4b\u8bd5.md';
        expect(toLocalSkillRelPath(root, outside)).toBe(outside);
        expect(resolveLocalSkillClickTarget(root, outside)).toBe(outside);
    });

    it('resolves a relative preview path exactly once', () => {
        expect(resolveLocalSkillClickTarget(root, '\u6d4b\u8bd5.md')).toBe(`${root}/\u6d4b\u8bd5.md`);
    });

    it('keeps system locations protected even in full-access UI mode', () => {
        expect(isProtectedLocalSystemPath('C:/Windows/System32/drivers/etc/hosts')).toBe(true);
        expect(isProtectedLocalSystemPath('C:/Program Files/App/app.exe')).toBe(true);
        expect(isProtectedLocalSystemPath('C:/Users/test/Documents/report.md')).toBe(false);
    });
});

describe('Local Skill generated outputs and skip dirs', () => {
    it('hides backup folders, meta, and outputs from listing', () => {
        expect(isSkippedLocalSkillEntryName('outputs')).toBe(true);
        expect(isSkippedLocalSkillEntryName('.local-skill')).toBe(true);
        expect(isSkippedLocalSkillEntryName('.干活.qdm-bak-mtl521ne-r9ee5gf9')).toBe(true);
        expect(isSkippedLocalSkillEntryName('SKILL.md')).toBe(false);
        expect(isSkippedLocalSkillEntryName('动漫seedance-pv')).toBe(false);
        expect(isLocalSkillSkippedRelPath('动漫seedance-pv/outputs')).toBe(true);
        expect(isLocalSkillSkippedRelPath('outputs/a.md')).toBe(true);
    });

    it('parks new markdown logs under outputs, but keeps source skill files', () => {
        expect(parkLocalSkillGeneratedMarkdownRelPath('文字资产.md', false)).toBe('outputs/文字资产.md');
        expect(parkLocalSkillGeneratedMarkdownRelPath('scripts/pv.md', false)).toBe('outputs/pv.md');
        expect(parkLocalSkillGeneratedMarkdownRelPath('SKILL.md', false)).toBe('SKILL.md');
        expect(parkLocalSkillGeneratedMarkdownRelPath('脚本.md', true)).toBe('脚本.md');
        expect(parkLocalSkillGeneratedMarkdownRelPath('outputs/已有.md', false)).toBe('outputs/已有.md');
    });

    it('rejects control characters in tool paths', () => {
        expect(() => resolveInsideLocalSkillRoot('E:/干活', 'E:\u0005e\u0005e')).toThrow('非法控制字符');
    });

    it('allows absolute paths inside the workspace under workspace access while blocking traversal outside', () => {
        expect(resolveInsideLocalSkillRoot('D:/workspace/proj', 'D:\\workspace\\proj\\refs\\Chapter_7.png', 'workspace'))
            .toBe('D:/workspace/proj/refs/Chapter_7.png');
        expect(() => resolveInsideLocalSkillRoot('D:/workspace/proj', 'D:/workspace/proj/../secret/a.png', 'workspace'))
            .toThrow('完全访问');
        expect(() => resolveInsideLocalSkillRoot('D:/workspace/proj', 'C:/Users/me/Desktop/a.png', 'workspace'))
            .toThrow('完全访问');
        expect(resolveInsideLocalSkillRoot('D:/workspace/proj', 'D:/workspace/proj/../secret/a.png', 'full'))
            .toBe('D:/workspace/secret/a.png');
    });

    it('sniffs real raster image MIME bytes and maps bmp accurately', () => {
        expect(sniffLocalSkillImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
        expect(sniffLocalSkillImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe('image/png');
        expect(sniffLocalSkillImageMime(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe('image/gif');
        expect(sniffLocalSkillImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
        expect(sniffLocalSkillImageMime(new Uint8Array([0x42, 0x4d, 0x00, 0x00]))).toBe('image/bmp');
        expect(sniffLocalSkillImageMime(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
        expect(mimeForLocalSkillMedia('sprite.bmp')).toBe('image/bmp');
    });
});
