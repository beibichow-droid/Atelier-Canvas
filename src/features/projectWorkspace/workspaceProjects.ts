import { useSyncExternalStore } from 'react';
import { generateId } from '../../utils/helpers';
import { resolveWorkspaceBase } from './workspaceHarnessPersistence';

/**
 * 工作台项目：与画布项目互相独立。每个项目一个文件夹（<缓存>/Workspace/<key>），
 * 列表存在 <缓存>/Workspace/.projects.json；当前打开的项目记在本机。
 */
export type WorkspaceProject = { key: string; name: string; createdAt: number; updatedAt: number };

const REGISTRY = '.projects.json';
const ACTIVE_KEY = 'qiaodoumayi_project_workspace_active';

type State = { projects: WorkspaceProject[]; activeKey: string; loaded: boolean };
let state: State = { projects: [], activeKey: '', loaded: false };
const listeners = new Set<() => void>();
function set(patch: Partial<State>) { state = { ...state, ...patch }; listeners.forEach(listener => listener()); }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useWorkspaceProjects(): State { return useSyncExternalStore(subscribe, () => state, () => state); }
export function getWorkspaceProjects(): State { return state; }

function native(path: string) { return /^[a-zA-Z]:\//.test(path) ? path.replace(/\//g, '\\') : path; }
const join = (a: string, b: string) => `${a.replace(/[\\/]+$/, '')}/${b}`;

/** resolveWorkspaceBase 会先等缓存目录就绪。 */
const waitForWorkspaceBase = resolveWorkspaceBase;

async function readRegistry(base: string): Promise<WorkspaceProject[] | null> {
    const { exists, readTextFile } = await import('@tauri-apps/plugin-fs');
    const path = native(join(base, REGISTRY));
    if (!await exists(path)) return null;
    try {
        const raw = JSON.parse(await readTextFile(path)) as WorkspaceProject[];
        return Array.isArray(raw) ? raw.filter(item => item && typeof item.key === 'string' && typeof item.name === 'string') : null;
    } catch { return null; }
}

async function writeRegistry(base: string, projects: WorkspaceProject[]): Promise<void> {
    const { mkdir, writeTextFile, rename } = await import('@tauri-apps/plugin-fs');
    await mkdir(native(base), { recursive: true });
    const target = join(base, REGISTRY);
    await writeTextFile(native(`${target}.tmp`), JSON.stringify(projects, null, 2));
    await rename(native(`${target}.tmp`), native(target));
}

/** 第一次打开时把已有的项目文件夹收进列表（旧版本按画布项目建过文件夹）。 */
async function discover(base: string): Promise<WorkspaceProject[]> {
    const { exists, readDir } = await import('@tauri-apps/plugin-fs');
    if (!await exists(native(base))) return [];
    const now = Date.now();
    return (await readDir(native(base)))
        .filter(entry => entry.isDirectory && !entry.name.startsWith('.'))
        .map((entry, index) => ({ key: entry.name, name: entry.name === 'default' ? '默认项目' : `项目 ${index + 1}`, createdAt: now, updatedAt: now }));
}

let loading: Promise<State> | null = null;
/** 同一时间只读一次；列表为空或漏了磁盘上的项目文件夹时，把文件夹补回列表。 */
export function loadWorkspaceProjects(): Promise<State> {
    loading ??= readProjects().finally(() => { loading = null; });
    return loading;
}

async function readProjects(): Promise<State> {
    const base = await waitForWorkspaceBase();
    if (!base) { set({ projects: [], activeKey: 'default', loaded: true }); return state; }
    const registry = await readRegistry(base);
    let projects = registry ?? [];
    const missing = (await discover(base)).filter(found => !projects.some(project => project.key === found.key));
    projects = [...projects, ...missing];
    if (!projects.length) projects = [{ key: `ws_${generateId()}`, name: '未命名项目', createdAt: Date.now(), updatedAt: Date.now() }];
    if (!registry || projects.length !== registry.length) await writeRegistry(base, projects);
    let activeKey = '';
    try { activeKey = localStorage.getItem(ACTIVE_KEY) || ''; } catch { /* 读不到就用最近的 */ }
    if (!projects.some(project => project.key === activeKey)) activeKey = [...projects].sort((a, b) => b.updatedAt - a.updatedAt)[0].key;
    set({ projects, activeKey, loaded: true });
    return state;
}

/** 改列表前先确保读过磁盘上的列表，否则会用空列表覆盖它。 */
async function ensureLoaded() {
    if (!state.loaded) await loadWorkspaceProjects();
}

async function save(projects: WorkspaceProject[]) {
    set({ projects });
    const base = await waitForWorkspaceBase();
    if (base) await writeRegistry(base, projects);
}

export function setActiveWorkspaceProject(key: string): void {
    try { localStorage.setItem(ACTIVE_KEY, key); } catch { /* 不记忆 */ }
    set({ activeKey: key });
}

export async function createWorkspaceProject(name: string): Promise<WorkspaceProject> {
    await ensureLoaded();
    const now = Date.now();
    const project = { key: `ws_${generateId()}`, name: name.trim().slice(0, 40) || '未命名项目', createdAt: now, updatedAt: now };
    await save([project, ...state.projects]);
    setActiveWorkspaceProject(project.key);
    return project;
}

export async function renameWorkspaceProject(key: string, name: string): Promise<void> {
    await ensureLoaded();
    const next = name.trim().slice(0, 40);
    if (next) await save(state.projects.map(project => (project.key === key ? { ...project, name: next, updatedAt: Date.now() } : project)));
}

/** 只从列表移除并删除文件夹；当前项目被删时切到最近的另一个。 */
export async function deleteWorkspaceProject(key: string): Promise<void> {
    await ensureLoaded();
    const rest = state.projects.filter(project => project.key !== key);
    if (!rest.length) rest.push({ key: `ws_${generateId()}`, name: '未命名项目', createdAt: Date.now(), updatedAt: Date.now() });
    await save(rest);
    if (state.activeKey === key) setActiveWorkspaceProject([...rest].sort((a, b) => b.updatedAt - a.updatedAt)[0].key);
    const base = await waitForWorkspaceBase();
    if (!base) return;
    const { exists, remove } = await import('@tauri-apps/plugin-fs');
    for (const path of [join(base, key), join(join(base, '.threads'), key)]) {
        if (await exists(native(path))) await remove(native(path), { recursive: true });
    }
}

/** 从云端同步下来的项目登记进本地列表（已有同 key 的项目时更新名称和时间）。 */
export async function adoptWorkspaceProject(project: WorkspaceProject): Promise<void> {
    await ensureLoaded();
    const rest = state.projects.filter(item => item.key !== project.key);
    await save([{ key: project.key, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt }, ...rest]);
}

/** 对话或文件有变化时刷新「最后编辑于」，最多每分钟写一次。 */
let lastTouch = 0;
export function touchWorkspaceProject(key: string): void {
    if (!state.loaded || !state.projects.some(project => project.key === key) || Date.now() - lastTouch < 60_000) return;
    lastTouch = Date.now();
    void save(state.projects.map(project => (project.key === key ? { ...project, updatedAt: Date.now() } : project)));
}
