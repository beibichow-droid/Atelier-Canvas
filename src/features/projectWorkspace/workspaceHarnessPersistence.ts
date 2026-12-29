import { chatSqliteGetMeta, chatSqliteSetMeta } from '../../utils/chatSqlite';
import { readLocalSkillRecord, writeLocalSkillRecord } from '../../utils/localSkillSessionDb';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import type { WorkspaceIndex, WorkspaceThreadBody } from './workspaceHarnessTypes';

/**
 * 工作台会话独立存储，不进画布 Chat 的会话表：
 * - 文件：<缓存目录>/Workspace/.threads/<项目>/index.json 与 <会话>.json，可直接备份或迁移；
 * - SQLite：同一份索引写进 chat.sqlite 的 meta 表，打开时取两边较新的一份，任一侧丢失都能恢复。
 * 非桌面环境（浏览器开发）退回 IndexedDB。
 */
export const WORKSPACE_DIR = 'Workspace';
const THREADS_DIR = '.threads';
const META_PREFIX = 'project-workspace:index:';

function joinPath(...parts: string[]): string {
    return parts.map((part, index) => (index === 0 ? part.replace(/[\\/]+$/, '') : part.replace(/^[\\/]+|[\\/]+$/g, '')))
        .filter(Boolean).join('/');
}

function native(path: string): string {
    return /^[a-zA-Z]:\//.test(path) ? path.replace(/\//g, '\\') : path;
}

/** 文件夹名只取项目 ID 里的安全字符，项目改名不影响路径。 */
export function workspaceProjectKey(projectId: string | null | undefined): string {
    const key = String(projectId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    return key || 'default';
}

/**
 * 缓存目录在应用启动后才从配置里读出来；刷新后马上打开工作台时还是空的，
 * 那时解析会落到备用目录，看起来就像内容丢了。先等它就绪（最多 4 秒）。
 */
export async function resolveWorkspaceBase(): Promise<string | null> {
    if (!isTauriEnvironment()) return null;
    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
    for (let waited = 0; waited < 4000 && !localCacheManager.getDirectoryPathTauri(); waited += 100) {
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    const cache = String(localCacheManager.getDirectoryPathTauri() || '').trim();
    if (cache) return joinPath(cache.replace(/\\/g, '/'), WORKSPACE_DIR);
    // 未设置缓存目录时放在 Harness 工作区父目录下，仍是本机可见的文件夹。
    const { harnessWorkspaceParent } = await import('../../utils/harnessWorkspace');
    return joinPath((await harnessWorkspaceParent()).replace(/\\/g, '/'), '项目工作台');
}

export async function resolveWorkspaceRoot(projectKey: string): Promise<string | null> {
    const base = await resolveWorkspaceBase();
    if (!base) return null;
    const root = joinPath(base, projectKey);
    const { mkdir } = await import('@tauri-apps/plugin-fs');
    await mkdir(native(root), { recursive: true });
    return root;
}

async function threadDir(projectKey: string): Promise<string | null> {
    const base = await resolveWorkspaceBase();
    return base ? joinPath(base, THREADS_DIR, projectKey) : null;
}

const writeQueues = new Map<string, Promise<void>>();

/**
 * 先写临时文件再改名，写到一半断电也不会留下半截 JSON。
 * 同一文件的写入排队执行，每次用自己的临时文件名：检查点、生图回写和定时保存会同时触发，
 * 共用一个 .tmp 时后一次改名会找不到文件而失败。
 */
export async function writeJsonFile(dir: string, name: string, value: unknown): Promise<void> {
    const target = joinPath(dir, name);
    const text = JSON.stringify(value);
    const previous = writeQueues.get(target) ?? Promise.resolve();
    const task = previous.catch(() => undefined).then(async () => {
        const { exists, mkdir, remove, rename, writeTextFile } = await import('@tauri-apps/plugin-fs');
        await mkdir(native(dir), { recursive: true });
        const temp = `${target}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.tmp`;
        await writeTextFile(native(temp), text);
        try {
            await rename(native(temp), native(target));
        } catch {
            // Windows 上杀毒或索引可能短暂占用目标文件，稍后再试一次。
            await new Promise(resolve => setTimeout(resolve, 120));
            try { await rename(native(temp), native(target)); }
            catch (error) { if (await exists(native(temp)).catch(() => false)) await remove(native(temp)).catch(() => undefined); throw error; }
        }
    });
    writeQueues.set(target, task);
    try { await task; } finally { if (writeQueues.get(target) === task) writeQueues.delete(target); }
}

async function readJsonFile<T>(dir: string, name: string): Promise<T | undefined> {
    const { exists, readTextFile } = await import('@tauri-apps/plugin-fs');
    const target = native(joinPath(dir, name));
    if (!await exists(target)) return undefined;
    try { return JSON.parse(await readTextFile(target)) as T; } catch { return undefined; }
}

function validIndex(value: unknown): value is WorkspaceIndex {
    const index = value as WorkspaceIndex | undefined;
    return !!index && Array.isArray(index.threads) && typeof index.updatedAt === 'number' && !!index.settings;
}

export async function loadWorkspaceIndex(projectKey: string): Promise<WorkspaceIndex | undefined> {
    const dir = await threadDir(projectKey);
    if (!dir) {
        const stored = await readLocalSkillRecord<WorkspaceIndex>(`pw:${projectKey}:index`).catch(() => undefined);
        return validIndex(stored) ? stored : undefined;
    }
    const [file, meta] = await Promise.all([
        readJsonFile<WorkspaceIndex>(dir, 'index.json').catch(() => undefined),
        chatSqliteGetMeta(META_PREFIX + projectKey).then(raw => (raw ? JSON.parse(raw) as WorkspaceIndex : undefined)).catch(() => undefined),
    ]);
    const candidates = [file, meta].filter(validIndex);
    return candidates.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

export async function saveWorkspaceIndex(projectKey: string, index: WorkspaceIndex): Promise<void> {
    const dir = await threadDir(projectKey);
    if (!dir) { await writeLocalSkillRecord(`pw:${projectKey}:index`, index); return; }
    await writeJsonFile(dir, 'index.json', index);
    await chatSqliteSetMeta(META_PREFIX + projectKey, JSON.stringify(index));
}

export async function loadWorkspaceThread(projectKey: string, threadId: string): Promise<WorkspaceThreadBody | undefined> {
    const dir = await threadDir(projectKey);
    if (!dir) return readLocalSkillRecord<WorkspaceThreadBody>(`pw:${projectKey}:thread:${threadId}`).catch(() => undefined);
    return readJsonFile<WorkspaceThreadBody>(dir, `${threadId}.json`);
}

export async function saveWorkspaceThread(projectKey: string, threadId: string, body: WorkspaceThreadBody): Promise<void> {
    const dir = await threadDir(projectKey);
    if (!dir) { await writeLocalSkillRecord(`pw:${projectKey}:thread:${threadId}`, body); return; }
    await writeJsonFile(dir, `${threadId}.json`, body);
}

export async function deleteWorkspaceThread(projectKey: string, threadId: string): Promise<void> {
    const dir = await threadDir(projectKey);
    if (!dir) { await writeLocalSkillRecord(`pw:${projectKey}:thread:${threadId}`, undefined); return; }
    const { exists, remove } = await import('@tauri-apps/plugin-fs');
    const target = native(joinPath(dir, `${threadId}.json`));
    if (await exists(target)) await remove(target);
}

/** 画板布局（每个资产组框被拖动后的偏移），和对话放在同一目录，不进工作区文件列表。 */
export type WorkspaceBoardState = { offsets: Record<string, { dx: number; dy: number }>; updatedAt: number };

export async function loadWorkspaceBoard(projectKey: string): Promise<WorkspaceBoardState | undefined> {
    const dir = await threadDir(projectKey);
    if (!dir) return readLocalSkillRecord<WorkspaceBoardState>(`pw:${projectKey}:board`).catch(() => undefined);
    return readJsonFile<WorkspaceBoardState>(dir, 'board.json');
}

export async function saveWorkspaceBoard(projectKey: string, board: WorkspaceBoardState): Promise<void> {
    const dir = await threadDir(projectKey);
    if (!dir) { await writeLocalSkillRecord(`pw:${projectKey}:board`, board); return; }
    await writeJsonFile(dir, 'board.json', board);
}
