import { isTeachingMode, teachingDraftKey } from './teachingMode';
/** Local Skill 工作区路径：按会话记在 LS，避免 SQLite 会话表丢额外字段。 */

const ROOTS_LS_KEY = 'qiaodoumayi_local_skill_roots';
const LAST_ROOT_LS_KEY = 'qiaodoumayi_local_skill_last_root';
const WORKSPACES_LS_KEY = 'qiaodoumayi_local_skill_workspaces';
const HIDDEN_WORKSPACES_LS_KEY = 'qiaodoumayi_local_skill_workspaces_hidden';
const HOME_WORKSPACE_ISOLATION_KEY = 'qiaodoumayi_studio_home_workspaces_isolated_v1';

/** 画布对话和开始创作各自记一份工作区，列表、上次路径和会话映射互不读写。 */
export type LocalSkillRootScope = 'canvas' | 'studio-home';

const SCOPE_KEYS: Record<LocalSkillRootScope, { roots: string; last: string; workspaces: string; hidden: string }> = {
    canvas: {
        roots: ROOTS_LS_KEY,
        last: LAST_ROOT_LS_KEY,
        workspaces: WORKSPACES_LS_KEY,
        hidden: HIDDEN_WORKSPACES_LS_KEY,
    },
    'studio-home': {
        roots: 'qiaodoumayi_studio_home_local_skill_roots',
        last: 'qiaodoumayi_studio_home_local_skill_last_root',
        workspaces: 'qiaodoumayi_studio_home_local_skill_workspaces',
        hidden: 'qiaodoumayi_studio_home_local_skill_workspaces_hidden',
    },
};

function scopeKeys(scope: LocalSkillRootScope) {
    const keys = SCOPE_KEYS[scope];
    return { roots: teachingDraftKey(keys.roots), last: teachingDraftKey(keys.last), workspaces: teachingDraftKey(keys.workspaces), hidden: teachingDraftKey(keys.hidden) };
}

function normalizeRootKey(path: string): string {
    return String(path || '')
        .trim()
        .replace(/\\/g, '/')
        .replace(/\/+$/, '')
        .toLowerCase();
}

export function sameLocalSkillRoot(a?: string | null, b?: string | null): boolean {
    const left = String(a || '').trim();
    const right = String(b || '').trim();
    if (!left || !right) return false;
    return normalizeRootKey(left) === normalizeRootKey(right);
}

export function localSkillWorkspaceName(path: string): string {
    const parts = String(path || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean);
    return parts[parts.length - 1] || path || '工作区';
}

function readWorkspaceList(scope: LocalSkillRootScope = 'canvas'): string[] {
    try {
        const raw = localStorage.getItem(scopeKeys(scope).workspaces);
        const parsed = JSON.parse(raw || '[]') as unknown;
        if (!Array.isArray(parsed)) return [];
        const out: string[] = [];
        const seen = new Set<string>();
        const teaching = !isTeachingMode() ? JSON.parse(localStorage.getItem(`${SCOPE_KEYS[scope].workspaces}_teaching`) || '[]') : [];
        for (const item of [...parsed, ...(Array.isArray(teaching) ? teaching : [])]) {
            const p = String(item || '').trim();
            const key = normalizeRootKey(p);
            if (!p || seen.has(key)) continue;
            seen.add(key);
            out.push(p);
        }
        return out;
    } catch {
        return [];
    }
}

function readHiddenWorkspaceKeys(scope: LocalSkillRootScope = 'canvas'): Set<string> {
    try {
        const raw = localStorage.getItem(scopeKeys(scope).hidden);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return new Set();
        return new Set(parsed.map((item) => normalizeRootKey(String(item || ''))).filter(Boolean));
    } catch {
        return new Set();
    }
}

function writeHiddenWorkspaceKeys(keys: Set<string>, scope: LocalSkillRootScope = 'canvas'): void {
    try {
        localStorage.setItem(scopeKeys(scope).hidden, JSON.stringify([...keys].filter(Boolean)));
    } catch {
        /* quota */
    }
}

/** Remove old shared registrations once, while leaving conversations and canvas preferences intact. */
function isolateLegacyHomeWorkspaces(): void {
    if (isTeachingMode()) return;
    try {
        if (localStorage.getItem(HOME_WORKSPACE_ISOLATION_KEY) === '1') return;
        const canvas = new Set([...readWorkspaceList('canvas'), ...Object.values(readMap('canvas')),
            localStorage.getItem(SCOPE_KEYS.canvas.last) || ''].map(normalizeRootKey).filter(Boolean));
        const home = SCOPE_KEYS['studio-home'];
        localStorage.setItem(home.workspaces, JSON.stringify(readWorkspaceList('studio-home').filter(path => !canvas.has(normalizeRootKey(path)))));
        if (canvas.has(normalizeRootKey(localStorage.getItem(home.last) || ''))) localStorage.removeItem(home.last);
        localStorage.setItem(HOME_WORKSPACE_ISOLATION_KEY, '1');
    } catch { /* Retry on the next read if local storage is temporarily unavailable. */ }
}

export function rememberLocalSkillWorkspace(path: string, scope: LocalSkillRootScope = 'canvas'): void {
    const p = String(path || '').trim();
    if (!p) return;
    if (scope === 'studio-home') isolateLegacyHomeWorkspaces();
    const hidden = readHiddenWorkspaceKeys(scope);
    hidden.delete(normalizeRootKey(p));
    writeHiddenWorkspaceKeys(hidden, scope);
    const next = [p, ...readWorkspaceList(scope).filter((item) => !sameLocalSkillRoot(item, p))];
    try {
        localStorage.setItem(scopeKeys(scope).workspaces, JSON.stringify(next.slice(0, 40)));
        localStorage.setItem(scopeKeys(scope).last, p);
    } catch {
        /* quota */
    }
    void import('./localSkillWorkspaceRecord')
        .then((mod) => mod.persistLocalSkillWorkspaceMarker(p, scope))
        .catch((error) => console.warn('[localSkill] workspace marker:', error));
}

export function isHiddenLocalSkillWorkspace(path?: string | null, scope: LocalSkillRootScope = 'canvas'): boolean {
    const p = String(path || '').trim();
    if (!p) return false;
    return readHiddenWorkspaceKeys(scope).has(normalizeRootKey(p));
}

export function forgetLocalSkillWorkspace(path: string, scope: LocalSkillRootScope = 'canvas'): void {
    const p = String(path || '').trim();
    if (!p) return;
    const next = readWorkspaceList(scope).filter((item) => !sameLocalSkillRoot(item, p));
    try {
        localStorage.setItem(scopeKeys(scope).workspaces, JSON.stringify(next));
        const last = String(localStorage.getItem(scopeKeys(scope).last) || '').trim();
        if (sameLocalSkillRoot(last, p)) localStorage.removeItem(scopeKeys(scope).last);
    } catch {
        /* ignore */
    }
    const hidden = readHiddenWorkspaceKeys(scope);
    hidden.add(normalizeRootKey(p));
    writeHiddenWorkspaceKeys(hidden, scope);
}

export function loadKnownLocalSkillWorkspaces(sessionRoots?: Array<string | undefined>, scope: LocalSkillRootScope = 'canvas'): string[] {
    if (scope === 'studio-home') isolateLegacyHomeWorkspaces();
    const hidden = readHiddenWorkspaceKeys(scope);
    const out: string[] = [];
    const seen = new Set<string>();
    const push = (path?: string) => {
        const p = String(path || '').trim();
        const key = normalizeRootKey(p);
        if (!p || seen.has(key) || hidden.has(key)) return;
        seen.add(key);
        out.push(p);
    };
    for (const path of readWorkspaceList(scope)) push(path);
    if (scope === 'canvas') {
        for (const path of sessionRoots || []) push(path);
        push(loadLastLocalSkillRoot(scope));
    }
    return out;
}

function readMap(scope: LocalSkillRootScope = 'canvas'): Record<string, string> {
    try {
        const raw = localStorage.getItem(scopeKeys(scope).roots);
        const shared = !isTeachingMode() ? JSON.parse(localStorage.getItem(`${SCOPE_KEYS[scope].roots}_teaching`) || '{}') : {};
        const parsed = { ...shared, ...JSON.parse(raw || '{}') } as unknown;
        if (!parsed || typeof parsed !== 'object') return {};
        const out: Record<string, string> = {};
        for (const [id, path] of Object.entries(parsed as Record<string, unknown>)) {
            const sid = String(id || '').trim();
            const p = String(path || '').trim();
            if (sid && p) out[sid] = p;
        }
        return out;
    } catch {
        return {};
    }
}

function writeMap(map: Record<string, string>, scope: LocalSkillRootScope = 'canvas'): void {
    try {
        localStorage.setItem(scopeKeys(scope).roots, JSON.stringify(map));
    } catch {
        /* quota */
    }
}

export function loadLocalSkillRootForSession(sessionId: string, scope: LocalSkillRootScope = 'canvas'): string | undefined {
    const id = String(sessionId || '').trim();
    if (!id) return undefined;
    return readMap(scope)[id];
}

export function saveLocalSkillRootForSession(sessionId: string, path: string, scope: LocalSkillRootScope = 'canvas'): void {
    const id = String(sessionId || '').trim();
    const p = String(path || '').trim();
    if (!id || !p) return;
    const map = readMap(scope);
    map[id] = p;
    writeMap(map, scope);
    rememberLocalSkillWorkspace(p, scope);
}

export function loadLastLocalSkillRoot(scope: LocalSkillRootScope = 'canvas'): string | undefined {
    if (scope === 'studio-home') isolateLegacyHomeWorkspaces();
    try {
        const p = String(localStorage.getItem(scopeKeys(scope).last) || '').trim();
        return p || undefined;
    } catch {
        return undefined;
    }
}

export function resolveLocalSkillRootPath(
    sessionId: string | undefined,
    sessionPath?: string | null,
): string | undefined {
    const fromSession = String(sessionPath || '').trim();
    if (fromSession) return fromSession;
    if (sessionId) {
        const stored = loadLocalSkillRootForSession(sessionId);
        if (stored) return stored;
    }
    // A last-used directory is a picker preference, never session membership.
    return undefined;
}

export function applyLocalSkillRootsToSessions<T extends { id: string; mode?: string; localSkillRootPath?: string }>(
    sessions: T[],
): T[] {
    if (!sessions.length) return sessions;
    let changed = false;
    const next = sessions.map((s) => {
        if (s.mode !== 'local-skill') return s;
        const path = resolveLocalSkillRootPath(s.id, s.localSkillRootPath);
        if (!path || path === s.localSkillRootPath) return s;
        changed = true;
        return { ...s, localSkillRootPath: path };
    });
    return changed ? next : sessions;
}
