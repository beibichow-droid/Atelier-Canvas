import * as disk from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';

const mock = vi.hoisted(() => ({ parent: '', documents: '', appData: '', failWrite: '', failRename: '', original: vi.fn(), download: vi.fn() }));
vi.mock('../localSkillSessionDb', () => ({ writeLocalSkillRecord: async () => {}, readLocalSkillRecord: async () => undefined }));
vi.mock('../studioHarnessSettings', () => ({ getStudioHarnessSettings: () => ({ workspaceParent: mock.parent }) }));
vi.mock('../historyLocalAssetResolve', () => ({ readLocalOriginalAssetBlob: mock.original }));
vi.mock('../tauriDownloader', () => ({ downloadWithFallback: mock.download }));
vi.mock('../lightboxDownload', () => ({ isLocalCacheThumbnailPathOrUrl: (url: string) => url.includes('/thumbs/') }));
vi.mock('../canvasStorageMode', () => ({ isTauriAssetProtocolUrl: () => false }));
vi.mock('@tauri-apps/api/path', async () => ({ join: (await import('node:path')).join, documentDir: async () => mock.documents, appDataDir: async () => mock.appData }));
vi.mock('@tauri-apps/plugin-fs', async () => {
    const fs = await import('node:fs/promises');
    const info = (s: Awaited<ReturnType<typeof fs.stat>>) => ({ isDirectory: s.isDirectory(), isFile: s.isFile(), isSymlink: s.isSymbolicLink(), size: s.size });
    return {
        mkdir: fs.mkdir, remove: fs.rm,
        rename: async (from: string, to: string) => { if (mock.failRename && to.endsWith(mock.failRename)) throw new Error('rename failed'); return fs.rename(from, to); },
        exists: (path: string) => fs.access(path).then(() => true, () => false),
        stat: async (path: string) => info(await fs.stat(path)), lstat: async (path: string) => info(await fs.lstat(path)),
        readDir: async (path: string) => (await fs.readdir(path, { withFileTypes: true })).map(entry => ({ name: entry.name, isDirectory: entry.isDirectory(), isFile: entry.isFile(), isSymlink: entry.isSymbolicLink() })),
        readFile: async (path: string) => new Uint8Array(await fs.readFile(path)),
        readTextFile: (path: string) => fs.readFile(path, 'utf8'),
        writeTextFile: (path: string, text: string) => fs.writeFile(path, text, 'utf8'),
        writeFile: async (path: string, bytes: Uint8Array, options?: { createNew?: boolean }) => {
            if (mock.failWrite && path.endsWith(mock.failWrite)) throw new Error('disk full');
            return fs.writeFile(path, bytes, { flag: options?.createNew ? 'wx' : 'w' });
        },
    };
});
import { createHarnessWorkspaceDirectory, harnessWorkspaceParent } from '../harnessWorkspace';
import { harnessImportPath, harnessSkillPackages, importHarnessSkills, listSharedHarnessSkills, loadSharedHarnessSkill, readHarnessSkillFolder, readHarnessSkillZip, sharedHarnessSkillRoot } from '../harnessSkillImport';
import { saveHarnessImageArtifacts } from '../harnessWorkspaceArtifacts';
import { listWorkspaceSkills, setWorkspaceSkillEnabled } from '../localSkillInstructions';
import { conversationScopeKey } from '../conversationBinding';

const text = (value: string) => new TextEncoder().encode(value);
const skill = (name: string) => text(`---\nname: ${name}\ndescription: A complete skill\n---\nRead scripts/run.py and assets/sample.bin.`);
// A real 1x1 PNG, retained byte-for-byte by export.
const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5XcAAAAASUVORK5CYII=', 'base64'));

describe.sequential('Harness workspace, complete skill imports and original-image export', () => {
    let root: string;
    beforeEach(async () => {
        root = await disk.mkdtemp(join(tmpdir(), 'atelier-harness-round1-'));
        mock.parent = join(root, 'workspaces'); mock.documents = join(root, 'documents'); mock.appData = join(root, 'app');
        mock.failWrite = ''; mock.failRename = '';
        mock.original.mockReset().mockResolvedValue(null);
        mock.download.mockReset().mockResolvedValue(new Blob([png]));
    });
    afterEach(async () => {
        if (dirname(root) !== tmpdir() || !basename(root).startsWith('atelier-harness-round1-')) throw new Error('Unexpected fixture directory');
        await disk.rm(root, { recursive: true, force: true });
    });
    it('creates fresh automatic workspaces, honors the parent, and refuses to adopt an existing folder', async () => {
        const first = await createHarnessWorkspaceDirectory();
        const second = await createHarnessWorkspaceDirectory();
        expect(first).not.toBe(second);
        expect(dirname(first)).toBe(mock.parent);
        expect((await disk.stat(first)).isDirectory()).toBe(true);
        const named = await createHarnessWorkspaceDirectory('角色设计');
        await disk.writeFile(join(named, 'keep.txt'), 'original');
        await expect(createHarnessWorkspaceDirectory('角色设计')).rejects.toThrow();
        expect(await disk.readFile(join(named, 'keep.txt'), 'utf8')).toBe('original');
        mock.parent = '';
        expect(await harnessWorkspaceParent()).toBe(join(mock.documents, 'Atelier 工作区'));
    });
    it.each(['../outside', 'a/b', 'a\\b', 'CON', 'bad:name', 'trailing.'])('rejects invalid workspace or package path %s', async name => {
        await expect(createHarnessWorkspaceDirectory(name)).rejects.toThrow();
        if (name !== 'a/b') expect(() => harnessImportPath(name)).toThrow();
        expect(await disk.readdir(root)).toEqual([]);
    });
    it('copies a folder with scripts, references and binary assets, exposes the base directory, and supports disabling', async () => {
        const source = join(root, 'source');
        for (const dir of ['scripts', 'references', 'assets', 'empty']) await disk.mkdir(join(source, dir), { recursive: true });
        await disk.writeFile(join(source, 'SKILL.md'), skill('creative-kit'));
        await disk.writeFile(join(source, 'scripts/run.py'), 'print("ready")');
        await disk.writeFile(join(source, 'references/guide.md'), '# Guide');
        await disk.writeFile(join(source, 'assets/sample.bin'), new Uint8Array([0, 255, 1, 200]));
        const shared = await sharedHarnessSkillRoot();
        await disk.mkdir(shared, { recursive: true });
        expect(await importHarnessSkills(shared, await readHarnessSkillFolder(source))).toEqual(['creative-kit']);
        const installed = join(shared, '.agents/skills/creative-kit');
        expect(await readHarnessSkillFolder(installed)).toEqual(await readHarnessSkillFolder(source));
        expect(await disk.readdir(join(installed, 'empty'))).toEqual([]);
        const records = await listSharedHarnessSkills();
        expect(records[0]).toMatchObject({ name: 'creative-kit', path: 'shared:.agents/skills/creative-kit/SKILL.md', enabled: true });
        expect((await loadSharedHarnessSkill(records[0].path)).basePath.replace(/\\/g, '/')).toBe(installed.replace(/\\/g, '/'));
        await setWorkspaceSkillEnabled(shared, '.agents/skills/creative-kit/SKILL.md', false);
        expect((await listSharedHarnessSkills())[0].enabled).toBe(false);
    });
    it('imports a multi-skill ZIP and lists every installed skill beyond the previous 40-item cutoff', async () => {
        const zip = new JSZip();
        for (let i = 0; i < 42; i++) {
            zip.file(`bundle/skill-${i}/SKILL.md`, skill(`skill-${i}`));
            zip.file(`bundle/skill-${i}/assets/a.bin`, png);
        }
        const files = await readHarnessSkillZip(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
        expect(await importHarnessSkills(root, files)).toHaveLength(42);
        expect(await listWorkspaceSkills(root)).toHaveLength(42);
        expect(new Uint8Array(await disk.readFile(join(root, '.agents/skills/skill-41/assets/a.bin')))).toEqual(png);
        await expect(importHarnessSkills(root, files)).rejects.toThrow('已存在');
        expect(await listWorkspaceSkills(root)).toHaveLength(42);
    });
    it('rejects traversal and links in ZIPs and incomplete packages before installing', async () => {
        const zip = new JSZip().file('../evil/SKILL.md', skill('evil'));
        await expect(readHarnessSkillZip(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow('路径');
        const link = new JSZip().file('skill/link', '../outside', { unixPermissions: 0o120777 });
        await expect(readHarnessSkillZip(await link.generateAsync({ type: 'uint8array', platform: 'UNIX' }))).rejects.toThrow('链接');
        expect(() => harnessSkillPackages(new Map([['README.md', text('empty')]]))).toThrow('SKILL.md');
        await expect(importHarnessSkills(root, new Map([['SKILL.md', skill('CON')]]))).rejects.toThrow('路径');
        expect(await disk.readdir(root)).toEqual([]);
    });
    it('rejects linked source directories and output ancestors', async () => {
        const target = join(root, 'outside'); await disk.mkdir(target);
        const linked = join(root, 'linked'); await disk.symlink(target, linked, 'junction');
        await expect(readHarnessSkillFolder(linked)).rejects.toThrow('实际');
        await disk.symlink(target, join(root, '.agents'), 'junction');
        await expect(importHarnessSkills(root, new Map([['SKILL.md', skill('safe')]]))).rejects.toThrow('实际');
        expect(await disk.readdir(target)).toEqual([]);
    });
    it('rolls back the entire import on write or commit failure and allows retry', async () => {
        const files = new Map([['a/SKILL.md', skill('a')], ['b/SKILL.md', skill('b')], ['b/run.py', text('print(1)')]]);
        mock.failWrite = 'run.py';
        await expect(importHarnessSkills(root, files)).rejects.toThrow('disk full');
        expect(await disk.readdir(join(root, '.agents/skills'))).toEqual([]);
        mock.failWrite = ''; mock.failRename = 'b';
        await expect(importHarnessSkills(root, files)).rejects.toThrow('rename failed');
        expect(await disk.readdir(join(root, '.agents/skills'))).toEqual([]);
        mock.failRename = '';
        expect(await importHarnessSkills(root, files)).toEqual(['a', 'b']);
    });
    const item = (): HistoryItem => ({ id: 'image-result', type: 'image', status: 'completed', url: 'https://example.test/original.png', prompt: '角色设计', harnessImage: {
        scope: conversationScopeKey('studio-home', root, 'thread'), workspaceRoot: root, requestId: 'request', messageId: 'reply', phase: 'running', modelId: 'model', ratio: '1:1', resolution: '1K', references: [],
    } } as HistoryItem);
    it('exports exact original bytes and metadata, is idempotent, and preserves existing user files', async () => {
        await disk.mkdir(join(root, 'outputs/images'), { recursive: true });
        await disk.writeFile(join(root, 'outputs/images/image-result-1.png'), 'user file');
        mock.original.mockResolvedValue(new Blob([png]));
        const image = { ...item(), _assetId: 'original-asset' };
        const paths = await saveHarnessImageArtifacts(image);
        expect(paths).toEqual(['outputs/images/image-result-1-1.png', 'outputs/images/image-result.prompt.md', 'outputs/images/image-result.json']);
        expect(new Uint8Array(await disk.readFile(join(root, paths[0])))).toEqual(png);
        expect(await disk.readFile(join(root, 'outputs/images/image-result-1.png'), 'utf8')).toBe('user file');
        expect(JSON.parse(await disk.readFile(join(root, 'outputs/images/image-result.json'), 'utf8'))).toMatchObject({ prompt: '角色设计', files: paths.slice(0, 2) });
        expect(await saveHarnessImageArtifacts(image)).toEqual(paths);
        expect(mock.download).not.toHaveBeenCalled();
        expect(mock.original).toHaveBeenCalledWith('original-asset', 'https://example.test/original.png', { allowPreviewFallback: false });
    });
    it('saves from an OSS original when the local cache only has a thumbnail, and files the image in the referenced asset folder', async () => {
        mock.original.mockResolvedValue(null);
        mock.download.mockResolvedValue(new Blob([png], { type: 'image/png' }));
        const image = { ...item(), url: 'local-asset://missing', originalUrl: 'https://example.test/thumbs/preview.png', _ossRemoteUrl: 'https://cdn.example.test/images/original.png',
            harnessImage: { ...item().harnessImage!, referencePaths: ['角色/草兽/参考.png'] } };
        const paths = await saveHarnessImageArtifacts(image);
        expect(paths[0]).toBe('角色/草兽/image-result-1.png');
        expect(paths.some(path => path.startsWith('角色/草兽/image-result'))).toBe(true);
        expect(mock.download).toHaveBeenCalledWith('https://cdn.example.test/images/original.png', expect.any(Number));
        expect(JSON.parse(await disk.readFile(join(root, paths.find(path => path.endsWith('.json'))!), 'utf8')).referencePaths).toEqual(['角色/草兽/参考.png']);
    });
    it('keeps the OSS address when the download fails, and still rejects a bad write', async () => {
        mock.download.mockRejectedValue(new Error('offline'));
        const linked = await saveHarnessImageArtifacts(item());
        const recordPath = linked.find(path => path.endsWith('.json'))!;
        const record = JSON.parse(await disk.readFile(join(root, recordPath), 'utf8'));
        expect(record.files.filter((path: string) => path.endsWith('.png'))).toEqual([]);
        expect(record.displays[0].ossUrl).toBe('https://example.test/original.png');
        mock.download.mockResolvedValue(new Blob([png]));
        mock.failWrite = '.png';
        await expect(saveHarnessImageArtifacts(item())).rejects.toThrow('disk full');
        mock.failWrite = '';
        expect((await saveHarnessImageArtifacts(item())).some(path => path.endsWith('.png'))).toBe(true);
        const thumb = await saveHarnessImageArtifacts({ ...item(), id: 'thumb-result', url: 'https://example.test/thumbs/preview.png' });
        expect(thumb.some(path => path.endsWith('.png'))).toBe(true);
        await expect(saveHarnessImageArtifacts({ ...item(), harnessImage: { ...item().harnessImage!, workspaceRoot: join(root, 'another') } })).rejects.toThrow('不一致');
    });
});
