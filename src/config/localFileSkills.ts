/**
 * Agent / Chat「本地浏览」Skill：只记住文件夹路径，每次从磁盘读 .md。
 * 不写入 saved_skills / Prompt words，和「本地缓存」（对话保存）分开。
 */

import { getSavedSkills, type SavedSkillItem } from './savedSkills';
import { isProtectedLocalSystemPath } from '../utils/localSkillWorkspace';

export const LOCAL_FILE_SKILLS_ROOT_KEY = 'qiaodoumayi_local_file_skills_root';
export const LOCAL_FILE_SKILLS_FOLDERS_KEY = 'qiaodoumayi_local_file_skills_folders';
export const LOCAL_FILE_SKILLS_CHANGED_EVENT = 'qiaodoumayi-local-file-skills-changed';
export const LOCAL_FILE_SKILL_ID_PREFIX = 'localfile:';

export const LOCAL_FILE_SKILL_SCAN_MAX_FILES = 800;
export const LOCAL_FILE_SKILL_SCAN_MAX_DEPTH = 5;
export const LOCAL_FILE_SKILL_SLASH_LIMIT = 40;
export const LOCAL_FILE_SKILL_CATALOG_LIMIT = 24;

const SKIP_DIR_NAMES = new Set([
    'node_modules',
    '.git',
    '.svn',
    '.hg',
    '__pycache__',
    '.ds_store',
    'outputs',
]);

const SKIP_FILE_NAMES = new Set([
    'readme.md',
    'readme',
    'security-report.md',
    'security-report.json',
    'marketplace-index.json',
    'classify-report.json',
    '_index.md',
    '_index',
]);

export type LocalFileSkillEntry = {
    id: string;
    name: string;
    relPath: string;
    absPath: string;
    category: string;
    rootPath?: string;
    rootLabel?: string;
};

export type LocalFileSkillDirListing = {
    folders: Array<{ name: string; relPath: string }>;
    files: LocalFileSkillEntry[];
};

export type BrowsableSkillItem = SavedSkillItem & {
    source: 'cache' | 'local-file';
    category?: string;
    rootLabel?: string;
};

let memoryIndex: LocalFileSkillEntry[] = [];
let scanToken = 0;

export function isLocalFileSkillId(id: string | null | undefined): boolean {
    return String(id || '').startsWith(LOCAL_FILE_SKILL_ID_PREFIX);
}

export function normalizeLocalFileSkillPath(path: string): string {
    return String(path || '').replace(/\\/g, '/').replace(/\/+$/, '').trim();
}

export function toWindowsLocalPath(path: string): string {
    const n = normalizeLocalFileSkillPath(path);
    if (/^[a-zA-Z]:\//.test(n)) return n.replace(/\//g, '\\');
    return n;
}

export function joinLocalFileSkillPath(root: string, rel: string): string {
    const r = normalizeLocalFileSkillPath(root);
    const rest = normalizeLocalFileSkillPath(rel).replace(/^\.\//, '').replace(/^\/+/, '');
    if (!rest || rest === '.') return r;
    return `${r}/${rest}`;
}

export function localFileSkillIdFromPath(absPath: string): string {
    return `${LOCAL_FILE_SKILL_ID_PREFIX}${normalizeLocalFileSkillPath(absPath)}`;
}

export function pathFromLocalFileSkillId(id: string): string {
    if (!isLocalFileSkillId(id)) return '';
    return normalizeLocalFileSkillPath(id.slice(LOCAL_FILE_SKILL_ID_PREFIX.length));
}

export function skillNameFromFileName(fileName: string): string {
    return String(fileName || '').replace(/\.(md|markdown)$/i, '').trim() || fileName;
}

export function categoryFromRelPath(relPath: string): string {
    const parts = normalizeLocalFileSkillPath(relPath).split('/').filter(Boolean);
    if (parts.length <= 1) return '未分类';
    return parts[0];
}

export function folderDisplayName(path: string): string {
    const n = normalizeLocalFileSkillPath(path);
    return n.split('/').filter(Boolean).pop() || n;
}

export function sameLocalFileSkillPath(a: string, b: string): boolean {
    return normalizeLocalFileSkillPath(a).toLowerCase() === normalizeLocalFileSkillPath(b).toLowerCase();
}

export function uniqueLocalFileSkillPaths(paths: string[]): string[] {
    const out: string[] = [];
    for (const raw of paths) {
        const path = normalizeLocalFileSkillPath(raw);
        if (!path) continue;
        if (out.some((item) => sameLocalFileSkillPath(item, path))) continue;
        out.push(path);
    }
    return out;
}

export function isBrowsableSkillDirName(name: string): boolean {
    const n = String(name || '').trim();
    if (!n || n === '.' || n === '..') return false;
    if (SKIP_DIR_NAMES.has(n.toLowerCase())) return false;
    if (n.startsWith('.') || n.startsWith('_')) return false;
    return true;
}

export function isBrowsableSkillFileName(name: string): boolean {
    const n = String(name || '').trim();
    if (!n) return false;
    if (n.startsWith('.') || n.startsWith('_')) return false;
    if (SKIP_FILE_NAMES.has(n.toLowerCase())) return false;
    return /\.(md|markdown)$/i.test(n);
}

export function filterBrowsableSkills<T extends { name: string; category?: string; description?: string; rootLabel?: string }>(
    items: T[],
    query: string,
): T[] {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return items;
    return items.filter((item) => {
        const name = item.name.toLowerCase();
        const category = String(item.category || '').toLowerCase();
        const desc = String(item.description || '').toLowerCase();
        const root = String(item.rootLabel || '').toLowerCase();
        return name.includes(keyword) || category.includes(keyword) || desc.includes(keyword) || root.includes(keyword);
    });
}

function emitLocalFileSkillsChanged(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(LOCAL_FILE_SKILLS_CHANGED_EVENT));
}

function persistFolders(folders: string[], current: string | null): void {
    const unique = uniqueLocalFileSkillPaths(folders);
    const nextCurrent = current && unique.some((item) => sameLocalFileSkillPath(item, current))
        ? normalizeLocalFileSkillPath(current)
        : unique[0] || '';
    try {
        if (unique.length) localStorage.setItem(LOCAL_FILE_SKILLS_FOLDERS_KEY, JSON.stringify(unique));
        else localStorage.removeItem(LOCAL_FILE_SKILLS_FOLDERS_KEY);
        if (nextCurrent) localStorage.setItem(LOCAL_FILE_SKILLS_ROOT_KEY, nextCurrent);
        else localStorage.removeItem(LOCAL_FILE_SKILLS_ROOT_KEY);
    } catch {
        /* ignore */
    }
}

export function getLocalFileSkillsFolders(): string[] {
    try {
        const raw = localStorage.getItem(LOCAL_FILE_SKILLS_FOLDERS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return uniqueLocalFileSkillPaths(parsed.map((item) => String(item || '')));
        }
        const legacy = normalizeLocalFileSkillPath(localStorage.getItem(LOCAL_FILE_SKILLS_ROOT_KEY) || '');
        return legacy ? [legacy] : [];
    } catch {
        return [];
    }
}

export function getLocalFileSkillsRoot(): string | null {
    const folders = getLocalFileSkillsFolders();
    if (folders.length === 0) return null;
    try {
        const current = normalizeLocalFileSkillPath(localStorage.getItem(LOCAL_FILE_SKILLS_ROOT_KEY) || '');
        if (current && folders.some((item) => sameLocalFileSkillPath(item, current))) return current;
    } catch {
        /* ignore */
    }
    return folders[0];
}

export function setLocalFileSkillsRoot(path: string | null): void {
    const folders = getLocalFileSkillsFolders();
    if (!path) {
        persistFolders([], null);
        memoryIndex = [];
        emitLocalFileSkillsChanged();
        return;
    }
    const next = normalizeLocalFileSkillPath(path);
    persistFolders(folders.length ? folders : [next], next);
    emitLocalFileSkillsChanged();
}

export function addLocalFileSkillsFolders(paths: string[]): string[] {
    const next = uniqueLocalFileSkillPaths([...getLocalFileSkillsFolders(), ...paths]);
    const added = paths.map(normalizeLocalFileSkillPath).filter(Boolean);
    persistFolders(next, added[added.length - 1] || getLocalFileSkillsRoot());
    return next;
}

export function removeLocalFileSkillsFolder(path: string): string[] {
    const next = getLocalFileSkillsFolders().filter((item) => !sameLocalFileSkillPath(item, path));
    persistFolders(next, getLocalFileSkillsRoot());
    memoryIndex = memoryIndex.filter((item) => !item.rootPath || !sameLocalFileSkillPath(item.rootPath, path));
    emitLocalFileSkillsChanged();
    return next;
}

export function getLocalFileSkillIndex(): LocalFileSkillEntry[] {
    return memoryIndex;
}

export function findLocalFileSkill(skillId?: string, name?: string): LocalFileSkillEntry | null {
    const id = String(skillId || '').trim();
    const query = String(name || '').trim().toLowerCase();
    if (id) {
        const exact = memoryIndex.find((item) => item.id === id);
        if (exact) return exact;
    }
    if (!query) return null;
    return memoryIndex.find((item) => item.name.trim().toLowerCase() === query)
        || memoryIndex.find((item) => item.name.trim().toLowerCase().includes(query))
        || null;
}

export function toBrowsableLocalFileSkill(entry: LocalFileSkillEntry): BrowsableSkillItem {
    const category = entry.rootLabel && entry.category && entry.category !== '未分类'
        ? `${entry.rootLabel} / ${entry.category}`
        : entry.rootLabel || entry.category;
    return {
        id: entry.id,
        name: entry.name,
        content: '',
        description: category,
        createdAt: 0,
        source: 'local-file',
        category,
        rootLabel: entry.rootLabel,
    };
}

export function toBrowsableCachedSkill(item: SavedSkillItem): BrowsableSkillItem {
    return { ...item, source: 'cache' };
}

export function resolveSkillLibraryItem(id: string | null | undefined): BrowsableSkillItem | null {
    const skillId = String(id || '').trim();
    if (!skillId) return null;
    if (isLocalFileSkillId(skillId)) {
        const fromIndex = memoryIndex.find((item) => item.id === skillId);
        if (fromIndex) return toBrowsableLocalFileSkill(fromIndex);
        const absPath = pathFromLocalFileSkillId(skillId);
        if (!absPath) return null;
        const name = skillNameFromFileName(absPath.split('/').pop() || absPath);
        return {
            id: skillId,
            name,
            content: '',
            description: categoryFromRelPath(absPath),
            createdAt: 0,
            source: 'local-file',
            category: categoryFromRelPath(absPath),
        };
    }
    try {
        const saved = getSavedSkills().find((item) => item.id === skillId);
        return saved ? toBrowsableCachedSkill(saved) : null;
    } catch {
        return null;
    }
}

function isTauriEnv(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as Window & { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
    return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

async function fsPlugin() {
    return import('@tauri-apps/plugin-fs');
}

export async function chooseLocalFileSkillsFolder(): Promise<string[] | null> {
    if (!isTauriEnv()) {
        throw new Error('选择本地 Skill 文件夹需在桌面端运行');
    }
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
        directory: true,
        multiple: true,
        title: '添加 Skill 本地浏览目录（可多选，读取其中的 .md，不写入缓存）',
        defaultPath: getLocalFileSkillsRoot()
            ? toWindowsLocalPath(getLocalFileSkillsRoot() as string)
            : undefined,
    });
    if (!selected) return null;
    const picked = (Array.isArray(selected) ? selected : [String(selected)])
        .map((item) => normalizeLocalFileSkillPath(item))
        .filter(Boolean);
    if (picked.length === 0) return null;
    for (const folder of picked) {
        if (isProtectedLocalSystemPath(folder)) {
            throw new Error(`不能选择系统保护目录：${folderDisplayName(folder)}`);
        }
    }
    addLocalFileSkillsFolders(picked);
    emitLocalFileSkillsChanged();
    return picked;
}

export async function listLocalFileSkillDir(
    rootPath: string,
    relPath = '.',
): Promise<LocalFileSkillDirListing> {
    const { readDir } = await fsPlugin();
    const abs = joinLocalFileSkillPath(rootPath, relPath);
    let entries: Array<{ name?: string | null; isDirectory?: boolean; isFile?: boolean }> = [];
    try {
        entries = await readDir(toWindowsLocalPath(abs));
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        throw new Error(`无法列出目录：${msg}`);
    }
    const folders: LocalFileSkillDirListing['folders'] = [];
    const files: LocalFileSkillEntry[] = [];
    for (const entry of entries) {
        const name = String(entry.name || '').trim();
        if (!name) continue;
        const childRel = relPath === '.' || relPath === '' ? name : `${normalizeLocalFileSkillPath(relPath)}/${name}`;
        if (entry.isDirectory) {
            if (!isBrowsableSkillDirName(name)) continue;
            folders.push({ name, relPath: childRel });
            continue;
        }
        if (!isBrowsableSkillFileName(name)) continue;
        const absPath = joinLocalFileSkillPath(rootPath, childRel);
        files.push({
            id: localFileSkillIdFromPath(absPath),
            name: skillNameFromFileName(name),
            relPath: childRel,
            absPath,
            category: categoryFromRelPath(childRel),
        });
    }
    folders.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    return { folders, files };
}

async function walkLocalFileSkills(
    rootPath: string,
    relPath: string,
    depth: number,
    budget: { left: number },
    out: LocalFileSkillEntry[],
): Promise<void> {
    if (budget.left <= 0 || depth > LOCAL_FILE_SKILL_SCAN_MAX_DEPTH) return;
    const listing = await listLocalFileSkillDir(rootPath, relPath);
    for (const file of listing.files) {
        if (budget.left <= 0) return;
        budget.left -= 1;
        out.push(file);
    }
    for (const folder of listing.folders) {
        if (budget.left <= 0) return;
        await walkLocalFileSkills(rootPath, folder.relPath, depth + 1, budget, out);
    }
}

export async function scanLocalFileSkills(
    rootPath: string,
    budget: { left: number } = { left: LOCAL_FILE_SKILL_SCAN_MAX_FILES },
): Promise<LocalFileSkillEntry[]> {
    const root = normalizeLocalFileSkillPath(rootPath);
    if (!root) return [];
    const out: LocalFileSkillEntry[] = [];
    await walkLocalFileSkills(root, '.', 1, budget, out);
    const rootLabel = folderDisplayName(root);
    return out.map((item) => ({ ...item, rootPath: root, rootLabel }));
}

export async function refreshLocalFileSkillIndex(): Promise<LocalFileSkillEntry[]> {
    const folders = getLocalFileSkillsFolders();
    const token = ++scanToken;
    if (folders.length === 0) {
        memoryIndex = [];
        emitLocalFileSkillsChanged();
        return [];
    }
    try {
        const next: LocalFileSkillEntry[] = [];
        const budget = { left: LOCAL_FILE_SKILL_SCAN_MAX_FILES };
        for (const root of folders) {
            if (budget.left <= 0) break;
            next.push(...await scanLocalFileSkills(root, budget));
        }
        if (token !== scanToken) return memoryIndex;
        memoryIndex = next;
        emitLocalFileSkillsChanged();
        return next;
    } catch (error) {
        if (token === scanToken) {
            memoryIndex = [];
            emitLocalFileSkillsChanged();
        }
        throw error;
    }
}

let ensurePromise: Promise<LocalFileSkillEntry[]> | null = null;

export function ensureLocalFileSkillIndex(): Promise<LocalFileSkillEntry[]> {
    if (memoryIndex.length > 0) return Promise.resolve(memoryIndex);
    if (ensurePromise) return ensurePromise;
    ensurePromise = refreshLocalFileSkillIndex().finally(() => {
        ensurePromise = null;
    });
    return ensurePromise;
}

export async function readLocalFileSkillContent(absPath: string): Promise<string> {
    const path = normalizeLocalFileSkillPath(absPath);
    if (!path) throw new Error('Skill 文件路径为空');
    if (isProtectedLocalSystemPath(path)) throw new Error('不能读取系统保护目录中的文件');
    const { readTextFile } = await fsPlugin();
    const text = await readTextFile(toWindowsLocalPath(path));
    if (!String(text || '').trim()) throw new Error('Skill 文件内容为空');
    return text;
}

export async function hydrateSkillLibraryItem(
    skill: Pick<SavedSkillItem, 'id' | 'name' | 'content'> | null | undefined,
): Promise<(Pick<SavedSkillItem, 'id' | 'name' | 'content'> & { filePath?: string }) | null> {
    if (!skill) return null;
    if (skill.content.trim()) return skill;
    const absPath = isLocalFileSkillId(skill.id)
        ? pathFromLocalFileSkillId(skill.id)
        : '';
    if (!absPath) return skill;
    const content = await readLocalFileSkillContent(absPath);
    return { ...skill, content, filePath: absPath };
}
