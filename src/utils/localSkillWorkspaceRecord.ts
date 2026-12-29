/**
 * 工作区登记集中保存在应用数据区，项目目录只存用户文件。
 * 旧 .local-skill 记录只读迁移；画布和首页的身份、会话索引分别保存。
 */

import { appDataDir } from '@tauri-apps/api/path';
import { canonicalWorkspaceRoot } from './conversationBinding';
import { atomicWriteLocalSkillText, localSkillPathExists } from './localSkillWorkspace';

export const LOCAL_SKILL_META_DIR = '.local-skill';
export type LocalSkillSessionSurface = 'canvas' | 'studio-home';
const WORKSPACE_FILE: Record<LocalSkillSessionSurface, string> = { canvas: 'workspace.json', 'studio-home': 'studio-home-workspace.json' };

export type LocalSkillWorkspaceMarker = {
    kind: 'qiaodoumayi-local-skill-workspace';
    version: 1;
    id: string;
    path: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    lastOpenedAt: number;
};

export type LocalSkillWorkspaceSessionIndexItem = {
    id: string;
    title: string;
    updatedAt: number;
};

type SessionsFile = {
    version: 1;
    sessions: LocalSkillWorkspaceSessionIndexItem[];
};

function normalizeSlashes(p: string): string {
    return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

function toWindowsPath(p: string): string {
    const n = normalizeSlashes(p);
    if (/^[a-zA-Z]:\//.test(n)) return n.replace(/\//g, '\\');
    return n;
}

function joinPath(root: string, rel: string): string {
    return `${normalizeSlashes(root)}/${rel.replace(/^\/+/, '')}`;
}

function folderTitle(path: string): string {
    const parts = normalizeSlashes(path).split('/').filter(Boolean);
    return parts[parts.length - 1] || path || '工作区';
}

function newId(): string {
    return `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function fsPlugin() {
    return import('@tauri-apps/plugin-fs');
}

async function ensureDir(absDir: string): Promise<void> {
    const { mkdir } = await fsPlugin();
    await mkdir(toWindowsPath(absDir), { recursive: true });
}

async function recordDirectory(root: string, surface: LocalSkillSessionSurface): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalWorkspaceRoot(root)));
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    return joinPath(await appDataDir(), `harness/storages/workspace/${surface}/${key}`);
}

const writes = new Map<string, Promise<unknown>>();
function serializeWrite<T>(root: string, surface: LocalSkillSessionSurface, write: () => Promise<T>): Promise<T> {
    const key = `${surface}:${canonicalWorkspaceRoot(root)}`;
    const pending = (writes.get(key) || Promise.resolve()).catch(() => undefined).then(write);
    writes.set(key, pending);
    void pending.finally(() => { if (writes.get(key) === pending) writes.delete(key); }).catch(() => undefined);
    return pending;
}

async function readText(absPath: string): Promise<string | null> {
    try {
        const { readTextFile } = await fsPlugin();
        return await readTextFile(toWindowsPath(absPath));
    } catch {
        return null;
    }
}

async function writeText(absPath: string, content: string): Promise<void> {
    await ensureDir(normalizeSlashes(absPath).replace(/\/[^/]+$/, ''));
    await atomicWriteLocalSkillText(absPath, content, await localSkillPathExists(absPath), crypto.randomUUID());
}

function parseMarker(raw: string, fallbackPath: string): LocalSkillWorkspaceMarker | null {
    try {
        const parsed = JSON.parse(raw) as Partial<LocalSkillWorkspaceMarker>;
        if (!parsed || parsed.kind !== 'qiaodoumayi-local-skill-workspace') return null;
        const path = String(parsed.path || fallbackPath).trim() || fallbackPath;
        return {
            kind: 'qiaodoumayi-local-skill-workspace',
            version: 1,
            id: String(parsed.id || '').trim() || newId(),
            path,
            title: String(parsed.title || '').trim() || folderTitle(path),
            createdAt: Number(parsed.createdAt) || Date.now(),
            updatedAt: Number(parsed.updatedAt) || Date.now(),
            lastOpenedAt: Number(parsed.lastOpenedAt) || Date.now(),
        };
    } catch {
        return null;
    }
}

export async function readLocalSkillWorkspaceMarker(rootPath: string, surface: LocalSkillSessionSurface = 'canvas'): Promise<LocalSkillWorkspaceMarker | null> {
    const root = normalizeSlashes(rootPath);
    if (!root) return null;
    const directory = await recordDirectory(root, surface);
    const raw = await readText(joinPath(directory, 'workspace.json'))
        ?? await readText(joinPath(root, `${LOCAL_SKILL_META_DIR}/${WORKSPACE_FILE[surface]}`));
    if (!raw) return null;
    return parseMarker(raw, root);
}

export async function persistLocalSkillWorkspaceMarker(rootPath: string, surface: LocalSkillSessionSurface = 'canvas'): Promise<LocalSkillWorkspaceMarker | null> {
    const root = normalizeSlashes(rootPath);
    if (!root) return null;
    return serializeWrite(root, surface, () => persistMarker(root, surface));
}

async function persistMarker(root: string, surface: LocalSkillSessionSurface): Promise<LocalSkillWorkspaceMarker | null> {
    try {
        const { stat } = await fsPlugin();
        if (!(await stat(toWindowsPath(root))).isDirectory) throw new Error('工作区必须是已存在的文件夹');
        const existing = await readLocalSkillWorkspaceMarker(root, surface);
        const now = Date.now();
        const next: LocalSkillWorkspaceMarker = existing
            ? { ...existing, path: root, title: existing.title || folderTitle(root), updatedAt: now, lastOpenedAt: now }
            : {
                  kind: 'qiaodoumayi-local-skill-workspace',
                  version: 1,
                  id: newId(),
                  path: root,
                  title: folderTitle(root),
                  createdAt: now,
                  updatedAt: now,
                  lastOpenedAt: now,
              };
        const directory = await recordDirectory(root, surface);
        await writeText(joinPath(directory, 'workspace.json'), `${JSON.stringify(next, null, 2)}\n`);
        // Copy the legacy index on first registration; keep the source for older builds.
        const indexPath = joinPath(directory, 'sessions.json');
        if (!(await localSkillPathExists(indexPath))) {
            const legacy = await readText(joinPath(root, `${LOCAL_SKILL_META_DIR}/${SESSION_FILE[surface]}`));
            if (legacy) {
                const parsed = JSON.parse(legacy) as SessionsFile;
                if (parsed.version === 1 && Array.isArray(parsed.sessions)) await writeText(indexPath, `${JSON.stringify(parsed, null, 2)}\n`);
            }
        }
        return next;
    } catch (error) {
        console.warn('[localSkill] persist workspace marker failed:', root, error);
        return null;
    }
}

const SESSION_FILE: Record<LocalSkillSessionSurface, string> = {
    canvas: 'sessions.json',
    'studio-home': 'studio-home-sessions.json',
};

export async function persistLocalSkillWorkspaceSessions(
    rootPath: string,
    sessions: LocalSkillWorkspaceSessionIndexItem[],
    surface: LocalSkillSessionSurface = 'canvas',
): Promise<void> {
    const root = normalizeSlashes(rootPath);
    if (!root) return;
    await serializeWrite(root, surface, async () => {
        try {
            if (!(await persistMarker(root, surface))) return;
            const items: LocalSkillWorkspaceSessionIndexItem[] = [];
            const seen = new Set<string>();
            for (const session of sessions) {
                const id = String(session.id || '').trim();
                if (!id || seen.has(id)) continue;
                seen.add(id);
                items.push({
                    id,
                    title: String(session.title || '').trim() || '新 Local Skill 对话',
                    updatedAt: Number(session.updatedAt) || Date.now(),
                });
            }
            const payload: SessionsFile = { version: 1, sessions: items };
            await writeText(joinPath(await recordDirectory(root, surface), 'sessions.json'), `${JSON.stringify(payload, null, 2)}\n`);
        } catch (error) {
            console.warn('[localSkill] persist workspace sessions failed:', root, error);
        }
    });
}

const persistTimers = new Map<string, number>();

export function schedulePersistLocalSkillWorkspaceSessions(
    rootPath: string,
    sessions: LocalSkillWorkspaceSessionIndexItem[],
    surface: LocalSkillSessionSurface = 'canvas',
): void {
    const root = normalizeSlashes(rootPath);
    if (!root) return;
    const timerKey = `${surface}:${canonicalWorkspaceRoot(root)}`;
    const prev = persistTimers.get(timerKey);
    if (prev) window.clearTimeout(prev);
    persistTimers.set(
        timerKey,
        window.setTimeout(() => {
            persistTimers.delete(timerKey);
            void persistLocalSkillWorkspaceSessions(root, sessions, surface);
        }, 500),
    );
}
