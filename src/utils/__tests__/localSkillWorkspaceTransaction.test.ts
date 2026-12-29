import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({
    files: new Map<string, string>(),
    failNextTempCommit: false,
    links: new Set<string>(),
    key(path: string) {
        return String(path).replace(/\\/g, '/');
    },
}));

vi.mock('@tauri-apps/plugin-fs', () => ({
    exists: vi.fn(async (path: string) => disk.files.has(disk.key(path))),
    mkdir: vi.fn(async () => undefined),
    lstat: vi.fn(async (path: string) => {
        const key = disk.key(path);
        const file = disk.files.has(key);
        const directory = [...disk.files.keys()].some(path => path.startsWith(`${key}/`));
        if (!file && !directory) throw new Error('missing');
        return { isFile: file, isDirectory: directory, isSymlink: disk.links.has(key) };
    }),
    stat: vi.fn(async (path: string) => {
        const key = disk.key(path);
        if (!disk.files.has(key)) throw new Error(`missing ${key}`);
        return { isDirectory: false, isFile: true };
    }),
    readTextFile: vi.fn(async (path: string) => {
        const key = disk.key(path);
        if (!disk.files.has(key)) throw new Error(`missing ${key}`);
        return disk.files.get(key) as string;
    }),
    writeTextFile: vi.fn(async (path: string, content: string) => {
        disk.files.set(disk.key(path), content);
    }),
    rename: vi.fn(async (from: string, to: string) => {
        const fromKey = disk.key(from);
        const toKey = disk.key(to);
        if (disk.failNextTempCommit && fromKey.includes('.qdm-tmp-')) {
            disk.failNextTempCommit = false;
            throw new Error('simulated commit failure');
        }
        if (!disk.files.has(fromKey)) throw new Error(`missing ${fromKey}`);
        const value = disk.files.get(fromKey) as string;
        disk.files.delete(fromKey);
        disk.files.set(toKey, value);
    }),
    remove: vi.fn(async (path: string) => {
        disk.files.delete(disk.key(path));
    }),
}));

import { invalidateLocalSkillFileCache } from '../localSkillFileCache';
import {
    buildLocalSkillDiffPreview,
    applyLocalSkillEdit,
    readLocalSkillText,
    undoLocalSkillWrite,
    deleteLocalSkillCreatedFiles,
    writeLocalSkillText,
} from '../localSkillWorkspace';

describe('Local Skill atomic file transactions', () => {
    const root = 'C:/workspace-transaction-test';
    const target = `${root}/SKILL.md`;

    beforeEach(() => {
        disk.files.clear();
        disk.links.clear();
        disk.failNextTempCommit = false;
        invalidateLocalSkillFileCache(root);
    });

    it('atomically swaps content, exposes a review excerpt, and remains undoable', async () => {
        disk.files.set(target, '# Old\nline');
        const written = await writeLocalSkillText(root, 'SKILL.md', '# New\nline');

        expect(written).toMatchObject({ atomic: true, created: false, relPath: 'SKILL.md' });
        expect(written.preview).toContain('- # Old');
        expect(written.preview).toContain('+ # New');
        expect(disk.files.get(target)).toBe('# New\nline');
        expect([...disk.files.keys()].some((path) => path.includes('.qdm-'))).toBe(false);

        await undoLocalSkillWrite(written.undoId);
        expect(disk.files.get(target)).toBe('# Old\nline');
        expect([...disk.files.keys()].some((path) => path.includes('.qdm-'))).toBe(false);
    });

    it('restores the previous file if the final rename fails', async () => {
        disk.files.set(target, '# Stable');
        disk.failNextTempCommit = true;

        await expect(writeLocalSkillText(root, 'SKILL.md', '# Broken')).rejects.toThrow(
            'simulated commit failure',
        );
        expect(disk.files.get(target)).toBe('# Stable');
        expect([...disk.files.keys()].some((path) => path.includes('.qdm-'))).toBe(false);
    });

    it('keeps previews compact for large file rewrites', () => {
        const preview = buildLocalSkillDiffPreview('notes.md', 'a\n'.repeat(2000), 'b\n'.repeat(2000), 300);
        expect(preview.length).toBeLessThanOrEqual(300);
        expect(preview).toContain('预览已截断');
    });

    it('refuses to write the workspace folder itself', async () => {
        await expect(writeLocalSkillText(root, '.', '# nope')).rejects.toThrow('工作区根目录');
        await expect(writeLocalSkillText(root, './', '# nope')).rejects.toThrow('工作区根目录');
    });

    it('parks a new markdown deliverable under outputs/', async () => {
        const written = await writeLocalSkillText(root, '文字资产.md', '# 整理\n第二行');
        expect(written.relPath.replace(/\\/g, '/')).toBe('outputs/文字资产.md');
        expect(written.created).toBe(true);
        expect(disk.files.get(`${root}/outputs/文字资产.md`)).toBe('# 整理\n第二行');
        expect(written.preview).toContain('+ # 整理');
    });
    it('keeps coding documentation in its project path and safely edits CJS code', async () => {
        const written = await writeLocalSkillText(root, 'docs/design.md', '# Design', 'workspace', { preservePath: true });
        expect(written.relPath).toBe('docs/design.md');
        disk.files.set(`${root}/index.cjs`, 'module.exports = 1;');
        const edit = await applyLocalSkillEdit(root, 'index.cjs', '= 1', '= 2', 'workspace', { coding: true });
        expect(edit.preview).toContain('- module.exports = 1;');
        expect(disk.files.get(`${root}/index.cjs`)).toBe('module.exports = 2;');
        disk.files.set(`${root}/repeat.ts`, 'x(); x();');
        await expect(applyLocalSkillEdit(root, 'repeat.ts', 'x()', 'y()', 'workspace', { coding: true })).rejects.toThrow('出现多次');
        expect(disk.files.get(`${root}/repeat.ts`)).toBe('x(); x();');
    });
    it.each([true, false])('preserves intervening edits and literal replacement text (coding=%s)', async coding => {
        const path = `${root}/shared.ts`;
        disk.files.set(path, 'first=1\nsecond=2');
        await readLocalSkillText(root, 'shared.ts');
        disk.files.set(path, 'first=1\nsecond=42');
        const edit = await applyLocalSkillEdit(root, 'shared.ts', 'first=1', 'first="$& $$"', 'workspace', { coding });
        expect(disk.files.get(path)).toBe('first="$& $$"\nsecond=42');
        await undoLocalSkillWrite(edit.undoId);
        expect(disk.files.get(path)).toBe('first=1\nsecond=42');
        await readLocalSkillText(root, 'shared.ts');
        disk.files.set(path, 'first=9\nsecond=42');
        await expect(applyLocalSkillEdit(root, 'shared.ts', 'first=1', 'first=3', 'workspace', { coding })).rejects.toThrow('原文');
        expect(disk.files.get(path)).toBe('first=9\nsecond=42');
    });
    it('restores the newer disk version if another writer wins while the edit is being staged', async () => {
        const path = `${root}/scene.ts`;
        disk.files.set(path, 'hero=1');
        const fs = await import('@tauri-apps/plugin-fs');
        vi.mocked(fs.writeTextFile).mockImplementationOnce(async (temp, text) => {
            disk.files.set(disk.key(String(temp)), String(text));
            disk.files.set(path, 'hero=9');
        });
        await expect(applyLocalSkillEdit(root, 'scene.ts', 'hero=1', 'hero=2', 'workspace', { coding: true })).rejects.toThrow('已变化');
        expect(disk.files.get(path)).toBe('hero=9');
        expect([...disk.files.keys()]).toEqual([path]);
    });
});

describe('conversation file cleanup', () => {
    const root = 'C:/cleanup-test';
    beforeEach(() => { disk.files.clear(); disk.links.clear(); invalidateLocalSkillFileCache(root); });
    const write = (path: string, content: string) => writeLocalSkillText(root, path, content, 'workspace', { preservePath: true });
    const file = (created: { undoId: string; relPath: string }, latest = created) => ({ relPath: created.relPath, createdUndoId: created.undoId, latestUndoId: latest.undoId });

    it('deletes a recorded new file after subsequent edits, preserves unrelated files, and supports retry', async () => {
        disk.files.set(`${root}/existing.txt`, 'keep');
        const created = await write('new.html', 'first');
        const latest = await write('new.html', 'final');
        await deleteLocalSkillCreatedFiles(root, [file(created, latest)]);
        expect(disk.files.get(`${root}/existing.txt`)).toBe('keep');
        expect(disk.files.has(`${root}/new.html`)).toBe(false);
        await deleteLocalSkillCreatedFiles(root, [file(created, latest)]);
    });
    it('keeps and reports a modified file while deleting the other recorded creations', async () => {
        const first = await write('one.html', 'one');
        const second = await write('two.html', 'two');
        disk.files.set(`${root}/two.html`, 'external modification');
        expect(await deleteLocalSkillCreatedFiles(root, [file(second), file(first)])).toEqual(['two.html']);
        expect(disk.files.has(`${root}/one.html`)).toBe(false);
        expect(disk.files.get(`${root}/two.html`)).toBe('external modification');
    });
    it('rejects existing files, mismatched roots, forged paths and expired provenance', async () => {
        disk.files.set(`${root}/existing.txt`, 'keep');
        const edit = await write('existing.txt', 'updated');
        await expect(deleteLocalSkillCreatedFiles(root, [file(edit)])).rejects.toThrow('新建记录');
        const created = await write('new.html', 'new');
        await expect(deleteLocalSkillCreatedFiles('C:/elsewhere', [file(created)])).rejects.toThrow('新建记录');
        await expect(deleteLocalSkillCreatedFiles(root, [{ ...file(created), relPath: '../new.html' }])).rejects.toThrow('跳出');
        await expect(deleteLocalSkillCreatedFiles(root, [{ ...file(created), latestUndoId: 'missing' }])).rejects.toThrow('新建记录');
        expect(disk.files.has(`${root}/new.html`)).toBe(true);
    });
    it('refuses to follow a replaced directory junction or a file symlink', async () => {
        const created = await write('nested/new.html', 'new');
        disk.links.add(`${root}/nested`);
        await expect(deleteLocalSkillCreatedFiles(root, [file(created)])).rejects.toThrow('链接目录');
        disk.links.clear(); disk.links.add(`${root}/nested/new.html`);
        await expect(deleteLocalSkillCreatedFiles(root, [file(created)])).rejects.toThrow('链接目录');
        expect(disk.files.has(`${root}/nested/new.html`)).toBe(true);
    });
});

it('refuses to undo over a later manual change, including a newly created file', async () => {
    const root = 'C:/workspace-conflict-test';
    const edit = await writeLocalSkillText(root, 'index.ts', 'generated', 'workspace', { preservePath: true });
    disk.files.set(`${root}/index.ts`, 'manual change');
    await expect(undoLocalSkillWrite(edit.undoId)).rejects.toThrow('后续修改');
    expect(disk.files.get(`${root}/index.ts`)).toBe('manual change');
});

it('can restore a persisted undo after the in-memory workspace module is reloaded', async () => {
    const root = 'C:/persistent-undo-test';
    disk.files.set(`${root}/index.ts`, 'before');
    const edit = await writeLocalSkillText(root, 'index.ts', 'after', 'workspace', { preservePath: true });
    vi.resetModules();
    const reloaded = await import('../localSkillWorkspace');
    await reloaded.undoLocalSkillWrite(edit.undoId);
    expect(disk.files.get(`${root}/index.ts`)).toBe('before');
});
