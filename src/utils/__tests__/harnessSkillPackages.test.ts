import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), dirs: new Set<string>() }));
const storage = vi.hoisted(() => {
    const items = new Map<string, string>();
    const value = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, next: string) => { items.set(key, String(next)); }, removeItem: (key: string) => { items.delete(key); }, clear: () => items.clear() };
    (globalThis as { localStorage?: unknown }).localStorage = value;
    return value;
});

vi.mock('@tauri-apps/api/path', () => ({
    join: async (...parts: string[]) => parts.join('/').replace(/\/+/g, '/'),
    appDataDir: async () => '/appdata',
}));
vi.mock('../localSkillFileEvents', () => ({ emitLocalSkillFileWrite: vi.fn() }));
vi.mock('../localSkillInstructions', () => ({
    workspaceSkillFolderName: (name: string) => name,
    listWorkspaceSkillRecords: async () => [],
    loadWorkspaceSkill: async () => ({}),
}));
vi.mock('@tauri-apps/plugin-fs', () => {
    const parent = (path: string) => path.slice(0, path.lastIndexOf('/'));
    const mkdir = async (path: string) => { for (let p = path; p && p !== '/'; p = parent(p)) disk.dirs.add(p); };
    const writeFile = async (path: string, bytes: Uint8Array) => { await mkdir(parent(path)); disk.files.set(path, bytes); };
    const children = (path: string) => {
        const names = new Set<string>();
        for (const key of [...disk.files.keys(), ...disk.dirs]) if (key.startsWith(`${path}/`)) names.add(key.slice(path.length + 1).split('/')[0]);
        return [...names];
    };
    return {
        exists: async (path: string) => disk.files.has(path) || disk.dirs.has(path),
        mkdir,
        writeFile,
        writeTextFile: async (path: string, text: string) => writeFile(path, new TextEncoder().encode(text)),
        readFile: async (path: string) => { const bytes = disk.files.get(path); if (!bytes) throw new Error(`missing ${path}`); return bytes; },
        readTextFile: async (path: string) => { const bytes = disk.files.get(path); if (!bytes) throw new Error(`missing ${path}`); return new TextDecoder().decode(bytes); },
        readDir: async (path: string) => children(path).map(name => ({ name, isDirectory: disk.dirs.has(`${path}/${name}`), isFile: disk.files.has(`${path}/${name}`), isSymlink: false })),
        lstat: async (path: string) => ({ isDirectory: disk.dirs.has(path), isFile: disk.files.has(path), isSymlink: false, size: disk.files.get(path)?.length ?? 0 }),
        stat: async (path: string) => ({ size: disk.files.get(path)?.length ?? 0, mtime: new Date() }),
        rename: async (from: string, to: string) => {
            for (const [key, value] of [...disk.files]) if (key === from || key.startsWith(`${from}/`)) { disk.files.delete(key); disk.files.set(to + key.slice(from.length), value); }
            for (const key of [...disk.dirs]) if (key === from || key.startsWith(`${from}/`)) { disk.dirs.delete(key); disk.dirs.add(to + key.slice(from.length)); }
            await mkdir(to);
        },
        remove: async (path: string) => {
            for (const key of [...disk.files.keys()]) if (key === path || key.startsWith(`${path}/`)) disk.files.delete(key);
            for (const key of [...disk.dirs]) if (key === path || key.startsWith(`${path}/`)) disk.dirs.delete(key);
        },
    };
});

import {
    getHarnessSkillRun,
    harnessSkillPackageTurn,
    harnessSkillRunFolderName,
    harnessSkillRunHeader,
    importHarnessSkillPackage,
    listHarnessSkillPackages,
    resolveHarnessSkillRun,
} from '../harnessSkillPackages';

const text = (value: string) => new TextEncoder().encode(value);
const SKILL = '---\nname: tnex-ai-director-2-22\ndescription: 从定稿剧本到成片交付\n---\n\n# TNEX\n';

function seedSkillFolder(root: string) {
    disk.files.set(`${root}/SKILL.md`, text(SKILL));
    disk.files.set(`${root}/VERSION`, text('2.22\n'));
    disk.files.set(`${root}/references/intake.md`, text('# intake'));
    for (const dir of [root, `${root}/references`, '/ws']) disk.dirs.add(dir);
}

beforeEach(() => {
    disk.files.clear();
    disk.dirs.clear();
    storage.clear();
});

describe('harnessSkillPackages', () => {
    it('registers a folder package in place with its version, without copying files', async () => {
        seedSkillFolder('/desk/tnex');
        const [pkg] = await importHarnessSkillPackage('"/desk/tnex"');
        expect(pkg).toMatchObject({ name: 'tnex-ai-director-2-22', version: '2.22', origin: 'folder', dir: '/desk/tnex', description: '从定稿剧本到成片交付' });
        expect([...disk.files.keys()].some(key => key.startsWith('/appdata'))).toBe(false);
        // 重复导入同一文件夹只更新原记录。
        const [again] = await importHarnessSkillPackage('/desk/tnex');
        expect(again.id).toBe(pkg.id);
        expect(listHarnessSkillPackages()).toHaveLength(1);
    });

    it('extracts a zip into app data and reuses it when the same version is imported again', async () => {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        zip.file('tnex/SKILL.md', SKILL);
        zip.file('tnex/VERSION', '2.22');
        zip.file('tnex/scripts/state-store.mjs', 'console.log(1)');
        disk.files.set('/desk/tnex.zip', await zip.generateAsync({ type: 'uint8array' }));
        disk.dirs.add('/desk');
        const [pkg] = await importHarnessSkillPackage('/desk/tnex.zip');
        expect(pkg.origin).toBe('zip');
        expect(pkg.dir.startsWith('/appdata/skill-packages/')).toBe(true);
        expect(disk.files.has(`${pkg.dir}/scripts/state-store.mjs`)).toBe(true);
        const [again] = await importHarnessSkillPackage('/desk/tnex.zip');
        expect(again.dir).toBe(pkg.dir);
    });

    it('creates a production folder with a read-only snapshot and reuses it on later turns', async () => {
        seedSkillFolder('/desk/tnex');
        const [pkg] = await importHarnessSkillPackage('/desk/tnex');
        const first = await harnessSkillPackageTurn('scope-1', '/ws', pkg.id, false);
        expect(first.run.runDir).toMatch(/^productions\/tnex-ai-director-2-22-\d{8}-\d{4}$/);
        const base = `/ws/${first.run.runDir}`;
        expect(disk.files.has(`${base}/skill/SKILL.md`)).toBe(true);
        expect(disk.files.has(`${base}/skill/references/intake.md`)).toBe(true);
        expect(disk.files.has(`${base}/RUN.md`)).toBe(true);
        // 技能包原目录没有被写入。
        expect([...disk.files.keys()].filter(key => key.startsWith('/desk/tnex/'))).toHaveLength(3);
        expect(first.boundSkill).toMatchObject({ path: `package:${pkg.id}`, basePath: `${base}/skill`, source: 'package' });
        expect(first.boundSkillIntro.brief).toBeUndefined();

        const second = await harnessSkillPackageTurn('scope-1', '/ws', pkg.id, true);
        expect(second.run.runDir).toBe(first.run.runDir);
        expect(second.boundSkillIntro.brief).toContain(first.run.runDir);

        // 另一个会话有自己的制作文件夹。
        const other = await resolveHarnessSkillRun('scope-2', '/ws', pkg.id);
        expect(other.created).toBe(true);
        expect(getHarnessSkillRun('scope-1')?.runDir).toBe(first.run.runDir);
    });

    it('starts a new folder when the previous one was deleted', async () => {
        seedSkillFolder('/desk/tnex');
        const [pkg] = await importHarnessSkillPackage('/desk/tnex');
        const first = await resolveHarnessSkillRun('scope-1', '/ws', pkg.id);
        for (const key of [...disk.files.keys()]) if (key.startsWith(`/ws/${first.run.runDir}`)) disk.files.delete(key);
        const next = await harnessSkillPackageTurn('scope-1', '/ws', pkg.id, true);
        expect(next.boundSkillIntro.brief).toBeUndefined();
        expect(disk.files.has(`/ws/${next.run.runDir}/skill/SKILL.md`)).toBe(true);
    });

    it('rejects a folder without SKILL.md', async () => {
        disk.dirs.add('/desk/empty');
        disk.files.set('/desk/empty/readme.md', text('x'));
        await expect(importHarnessSkillPackage('/desk/empty')).rejects.toThrow('SKILL.md');
    });

    it('names folders safely and tells the agent to stop at director gates', () => {
        expect(harnessSkillRunFolderName('a/b c', new Date(2026, 4, 3, 9, 5))).toBe('a-b-c-20260503-0905');
        const header = harnessSkillRunHeader({ packageId: 'p', packageName: 'tnex', version: '2.22', rootPath: '/ws', runDir: 'productions/tnex-1', createdAt: 0 });
        expect(header).toContain('productions/tnex-1/skill/');
        expect(header).toContain('ask_user_question');
    });
});
