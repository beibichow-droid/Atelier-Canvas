import { appDataDir, join } from '@tauri-apps/api/path';
import * as fs from '@tauri-apps/plugin-fs';
import { emitLocalSkillFileWrite } from './localSkillFileEvents';
import { listWorkspaceSkillRecords, loadWorkspaceSkill, workspaceSkillFolderName } from './localSkillInstructions';

export type SkillFiles = Map<string, Uint8Array> & { directories?: string[] };
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;

export function harnessImportPath(value: string): string {
    const path = value.replace(/\/$/, '');
    if (!path || path.split('/').some(part => !part || part === '.' || part === '..' || /[\\<>:"|?*\u0000-\u001f]|[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new Error(`技能包包含不可用路径：${value}`);
    return path;
}

/** Check existing ancestors before touching a package or an output directory. */
export async function ensureHarnessDirectory(root: string, relative: string): Promise<string> {
    const rootInfo = await fs.lstat(root);
    if (!rootInfo.isDirectory || rootInfo.isSymlink) throw new Error('工作区必须是实际文件夹，不能是链接');
    let current = root;
    for (const part of harnessImportPath(relative).split('/')) {
        current = await join(current, part);
        if (!(await fs.exists(current))) {
            try { await fs.mkdir(current); }
            catch (error) { if (!(await fs.exists(current))) throw error; }
        }
        const info = await fs.lstat(current);
        if (!info.isDirectory || info.isSymlink) throw new Error(`目标不是实际文件夹：${current}`);
    }
    return current;
}

function addFile(files: SkillFiles, path: string, bytes: Uint8Array): void {
    const safe = harnessImportPath(path);
    if ([...files.keys()].some(key => key.toLowerCase() === safe.toLowerCase())) throw new Error(`技能包有重复文件：${safe}`);
    if (bytes.length > MAX_FILE_BYTES || files.size >= MAX_FILES || [...files.values()].reduce((size, value) => size + value.length, bytes.length) > MAX_TOTAL_BYTES) throw new Error('技能包超过限制：最多 2000 个文件、单文件 32 MB、总共 128 MB');
    files.set(safe, bytes);
}

export async function readHarnessSkillFolder(path: string): Promise<SkillFiles> {
    const info = await fs.lstat(path);
    if (!info.isDirectory || info.isSymlink) throw new Error('请选择实际的技能文件夹');
    const files: SkillFiles = new Map();
    files.directories = [];
    let visited = 0;
    const walk = async (directory: string, relative: string, depth: number) => {
        if (depth > 20) throw new Error('技能目录层级过深');
        for (const entry of await fs.readDir(directory)) {
            if (++visited > MAX_FILES) throw new Error('技能包文件和目录过多');
            const rel = harnessImportPath(relative ? `${relative}/${entry.name}` : entry.name);
            const absolute = await join(directory, entry.name);
            const stat = await fs.lstat(absolute);
            if (stat.isSymlink) throw new Error(`技能包包含链接，请先复制实际文件：${rel}`);
            if (stat.isDirectory) { files.directories!.push(rel); await walk(absolute, rel, depth + 1); }
            else if (stat.isFile) {
                if (stat.size > MAX_FILE_BYTES) throw new Error(`技能文件超过 32 MB：${rel}`);
                addFile(files, rel, await fs.readFile(absolute));
            } else throw new Error(`不支持的技能文件：${rel}`);
        }
    };
    await walk(path, '', 0);
    return files;
}

export async function readHarnessSkillZip(bytes: Uint8Array): Promise<SkillFiles> {
    if (bytes.length > MAX_TOTAL_BYTES) throw new Error('技能 ZIP 超过 128 MB');
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(bytes);
    const files: SkillFiles = new Map();
    files.directories = [];
    const entries = Object.values(zip.files);
    if (entries.length > MAX_FILES) throw new Error('技能包文件和目录过多');
    for (const entry of entries) {
        const original = (entry as typeof entry & { unsafeOriginalName?: string }).unsafeOriginalName || entry.name;
        harnessImportPath(original);
        if (((Number(entry.unixPermissions) >>> 12) & 15) === 10) throw new Error(`技能 ZIP 包含链接：${original}`);
        if (entry.dir) files.directories.push(harnessImportPath(original));
        if (!entry.dir) {
            // JSZip's parsed central-directory size bounds allocation before inflation.
            const size = (entry as typeof entry & { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
            if (size === undefined || size > MAX_FILE_BYTES || size + [...files.values()].reduce((sum, data) => sum + data.length, 0) > MAX_TOTAL_BYTES) throw new Error(`技能 ZIP 解压大小超限：${original}`);
            addFile(files, original, await entry.async('uint8array'));
        }
    }
    return files;
}

export function harnessSkillPackages(files: SkillFiles): Array<{ name: string; root: string; files: SkillFiles; directories: string[] }> {
    const roots = [...files.keys()].filter(path => /(^|\/)SKILL\.md$/i.test(path)).map(path => path.slice(0, -8)).sort((a, b) => a.length - b.length);
    const selected = roots.filter((root, index) => !roots.slice(0, index).some(parent => root.startsWith(parent)));
    if (!selected.length) throw new Error('没有找到 SKILL.md，请选择完整技能文件夹或 ZIP');
    const names = new Set<string>();
    return selected.map(root => {
        const entry = [...files.keys()].find(path => path.toLowerCase() === `${root}skill.md`.toLowerCase())!;
        const content = new TextDecoder('utf-8', { fatal: true }).decode(files.get(entry));
        const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
        const name = workspaceSkillFolderName((frontmatter.match(/^name:\s*([^\r\n]+)/m)?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2'));
        harnessImportPath(name);
        if (!/^description:\s*\S/m.test(frontmatter)) throw new Error(`${name} 的 SKILL.md 缺少 description`);
        if (names.has(name.toLowerCase())) throw new Error(`技能包内有同名技能：${name}`);
        names.add(name.toLowerCase());
        return { name, root, directories: (files.directories || []).filter(path => path.startsWith(root) && path.length > root.length).map(path => path.slice(root.length)), files: new Map([...files].filter(([path]) => path.startsWith(root)).map(([path, bytes]) => [path === entry ? 'SKILL.md' : path.slice(root.length), bytes])) };
    });
}

export async function sharedHarnessSkillRoot(): Promise<string> {
    return join(await appDataDir(), 'harness-library');
}

let importing = false;
export async function importHarnessSkills(root: string, files: SkillFiles): Promise<string[]> {
    if (importing) throw new Error('已有技能正在导入，请稍后重试');
    const packages = harnessSkillPackages(files);
    importing = true;
    let stage = '';
    const installed: string[] = [];
    try {
        const target = await ensureHarnessDirectory(root, '.agents/skills');
        for (const pack of packages) if (await fs.exists(await join(target, pack.name))) throw new Error(`技能 ${pack.name} 已存在，原文件已保留`);
        const staging = await join(target, `.import-${crypto.randomUUID()}`);
        await fs.mkdir(staging);
        stage = staging;
        for (const pack of packages) {
            const directory = await join(stage, pack.name);
            await fs.mkdir(directory);
            for (const relative of pack.directories) await fs.mkdir(await join(directory, harnessImportPath(relative)), { recursive: true });
            for (const [relative, bytes] of pack.files) {
                const safe = harnessImportPath(relative);
                const parent = safe.slice(0, safe.lastIndexOf('/'));
                if (safe.includes('/')) await fs.mkdir(await join(directory, parent), { recursive: true });
                const path = await join(directory, safe);
                await fs.writeFile(path, bytes);
                const written = await fs.readFile(path);
                if (written.length !== bytes.length || !written.every((byte, index) => byte === bytes[index])) throw new Error(`技能文件回读校验失败：${safe}`);
            }
        }
        for (const pack of packages) {
            const destination = await join(target, pack.name);
            if (await fs.exists(destination)) throw new Error(`技能 ${pack.name} 已存在，原文件已保留`);
            await fs.rename(await join(stage, pack.name), destination);
            installed.push(destination);
        }
        for (const pack of packages) emitLocalSkillFileWrite({ rootPath: root, relPath: `.agents/skills/${pack.name}/SKILL.md`, absPath: await join(target, pack.name, 'SKILL.md') });
        return packages.map(pack => pack.name);
    } catch (error) {
        for (const path of installed) await fs.remove(path, { recursive: true });
        throw error;
    } finally {
        try { if (stage) await fs.remove(stage, { recursive: true }); }
        finally { importing = false; }
    }
}

export async function listSharedHarnessSkills() {
    const root = await sharedHarnessSkillRoot();
    return (await listWorkspaceSkillRecords(root)).map(skill => ({ ...skill, path: `shared:${skill.path}` }));
}

export async function loadSharedHarnessSkill(path: string) {
    const root = await sharedHarnessSkillRoot();
    return { ...await loadWorkspaceSkill(root, path.replace(/^shared:/, '')), path };
}
