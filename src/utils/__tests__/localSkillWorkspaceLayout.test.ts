import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../localSkillSessionDb', () => ({ writeLocalSkillRecord: async () => {}, readLocalSkillRecord: async () => undefined }));
vi.mock('@tauri-apps/plugin-fs', async () => {
    const fs = await import('node:fs/promises');
    return {
        mkdir: fs.mkdir, rename: fs.rename, remove: fs.rm,
        exists: async (path: string) => fs.access(path).then(() => true, () => false),
        stat: async (path: string) => { const s = await fs.stat(path); return { isDirectory: s.isDirectory(), isFile: s.isFile() }; },
        readDir: async (path: string) => (await fs.readdir(path, { withFileTypes: true })).map(entry => ({ name: entry.name, isDirectory: entry.isDirectory() })),
        readTextFile: (path: string) => fs.readFile(path, 'utf8'),
        writeTextFile: (path: string, content: string) => fs.writeFile(path, content, 'utf8'),
    };
});
import { ensureLocalSkillWorkspaceDirectory, globLocalSkillFiles, grepLocalSkillFiles, grepLocalSkillPage, listLocalSkillDir, localSkillChildFolderRel, mkdirLocalSkillPath, readLocalSkillText, writeLocalSkillText } from '../localSkillWorkspace';

describe.sequential('Harness workspace layout on disk', () => {
    let root: string;
    beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'atelier-harness-layout-')); });
    afterEach(async () => {
        if (dirname(root) !== tmpdir() || !basename(root).startsWith('atelier-harness-layout-')) throw new Error('Unexpected fixture directory');
        await rm(root, { recursive: true, force: true });
    });
    it('creates requested nested paths and discovers and rereads generated files', async () => {
        await mkdirLocalSkillPath(root, 'assets/reference');
        await mkdirLocalSkillPath(root, 'assets/reference');
        await writeLocalSkillText(root, 'outputs/pelican.html', '<html>pelican</html>', 'workspace', { preservePath: true });
        await writeLocalSkillText(root, 'docs/notes.md', '# notes', 'workspace', { preservePath: true });
        expect(await readFile(join(root, 'docs/notes.md'), 'utf8')).toBe('# notes');
        expect((await listLocalSkillDir(root, '.', 'workspace', { coding: true })).map(entry => entry.name)).toEqual(['assets', 'docs', 'outputs']);
        expect(await globLocalSkillFiles(root, '**/*.html', 80, { coding: true })).toEqual(['outputs/pelican.html']);
        expect((await grepLocalSkillFiles(root, 'pelican', '**/*.html', { coding: true }))[0]).toMatchObject({ relPath: 'outputs/pelican.html', line: 1 });
        expect((await readLocalSkillText(root, 'outputs/pelican.html', { coding: true })).content).toBe('<html>pelican</html>');
        // The separate legacy canvas material workflow retains its source-only search.
        expect(await globLocalSkillFiles(root, '**/*.html')).toEqual([]);
        expect(await readdir(root)).not.toContain('.local-skill');
    });
    it('propagates file-versus-directory conflicts and missing paths without creating elsewhere', async () => {
        await writeFile(join(root, 'conflict'), 'existing');
        await expect(mkdirLocalSkillPath(root, 'conflict/child')).rejects.toThrow();
        await expect(writeLocalSkillText(root, 'conflict/child.txt', 'new', 'workspace', { preservePath: true })).rejects.toThrow();
        await expect(mkdirLocalSkillPath(root, '')).rejects.toThrow('目录路径');
        expect(await readFile(join(root, 'conflict'), 'utf8')).toBe('existing');
        expect(await readdir(root)).toEqual(['conflict']);
    });
    it('reads a long design brief to the last line with the returned offsets', async () => {
        const lines = Array.from({ length: 165 }, (_, i) => `设计规范 ${i + 1}`);
        await writeFile(join(root, 'brief.md'), lines.join('\n'));
        const read = (offset = 0) => readLocalSkillText(root, 'brief.md', { offset, limit: 80 });
        const first = await read();
        expect(first.nextOffset).toBe(80);
        const second = await read(first.nextOffset);
        expect(second.nextOffset).toBe(160);
        const last = await read(second.nextOffset);
        expect(last.nextOffset).toBeUndefined();
        expect([first, second, last].map(page => page.content).join('\n')).toBe(lines.join('\n'));
    });
    it('continues the same search past 80 files and through a dense file without losing hits', async () => {
        await Promise.all(Array.from({ length: 80 }, (_, index) => writeFile(join(root, `a${index}.ts`), 'export {};')));
        const nested = join(root, ...Array(10).fill('design'));
        await mkdir(nested, { recursive: true });
        await writeFile(join(nested, 'palette.ts'), Array(85).fill('palette').join('\n'));
        const first = await grepLocalSkillPage(root, 'palette', '**/*.ts', { coding: true });
        expect(first).toMatchObject({ hits: [], scannedFiles: 80, complete: false });
        const lines: number[] = [];
        let page = first;
        while (page.nextCursor) {
            const cursor = page.nextCursor;
            page = await grepLocalSkillPage(root, 'palette', '**/*.ts', { coding: true, cursor });
            expect(page.nextCursor).not.toBe(cursor);
            expect(JSON.stringify(page).length).toBeLessThan(4000);
            lines.push(...page.hits.map(hit => hit.line));
        }
        expect(page.complete).toBe(true);
        expect(lines).toEqual(Array.from({ length: 85 }, (_, i) => i + 1));
    });
    it('creates a missing workspace directory and one child folder name', async () => {
        const missing = join(root, 'new-workspace');
        vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
        try {
            await ensureLocalSkillWorkspaceDirectory(missing);
            expect(await readdir(root)).toContain('new-workspace');
            await expect(ensureLocalSkillWorkspaceDirectory(missing)).resolves.toBeUndefined();
            expect(localSkillChildFolderRel('outputs', '角色')).toBe('outputs/角色');
            expect(localSkillChildFolderRel('', 'assets')).toBe('assets');
            expect(() => localSkillChildFolderRel('.', '../outside')).toThrow('目录路径');
        } finally {
            vi.unstubAllGlobals();
        }
    });
    it('still skips private metadata and transaction files while listing ordinary output folders', async () => {
        for (const directory of ['.local-skill', '.git', 'outputs']) await mkdir(join(root, directory));
        await writeFile(join(root, '.draft.qdm-tmp-test'), 'pending');
        expect((await listLocalSkillDir(root, '.', 'workspace', { coding: true })).map(entry => entry.name)).toEqual(['outputs']);
    });
});
