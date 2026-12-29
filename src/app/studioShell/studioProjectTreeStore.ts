import { invoke } from '@tauri-apps/api/core';
import { exists, readFile } from '@tauri-apps/plugin-fs';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { ensureProjectManagementRootExists, formatProjectManagementFullPath, generateProjectId, saveProject } from '../../utils/projectStore';
import { PROJECT_MANAGEMENT_DIR_NAME } from '../../utils/projectFileStore';
import type { ProjectPayload } from '../projectPersistence/projectTypes';
import { isTeachingMode, isTeachingVisible, isTeachingProjectId, markTeachingRecords, mergeTeachingRecords } from '../../utils/teachingMode';

export type StudioProject = { id: string; name: string; canvasIds: string[]; collapsed: boolean; pinned?: boolean; teaching?: boolean };
export type StudioProjectsFile = { projects: StudioProject[]; pinnedCanvasIds: string[]; canvasOrder?: string[] };
export const DEFAULT_STUDIO_PROJECT_NAME = '未命名项目';
export const DEFAULT_STUDIO_CANVAS_NAME = '未命名画布';
export const STUDIO_PROJECTS_CHANGED_EVENT = 'studio-projects-changed';
const FILE = 'studio-projects.json';

export function nextStudioDefaultName(existing: string[], base: string): string {
    if (!existing.includes(base)) return base;
    for (let n = 2; ; n++) {
        const next = `${base} ${n}`;
        if (!existing.includes(next)) return next;
    }
}

/** 置顶项目优先，否则用目录里的第一个项目。 */
export function preferredStudioProject(projects: StudioProject[]): StudioProject | undefined {
    return [...projects].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))[0];
}

export function appendStudioWorkspace(projects: StudioProject[], canvasId: string): { project: StudioProject; projects: StudioProject[] } {
    // 已有项目时放入排在最前的项目（置顶优先），不再每次新建项目文件夹
    const existing = preferredStudioProject(projects);
    if (existing) {
        const project = { ...existing, canvasIds: [...existing.canvasIds, canvasId], collapsed: false };
        return { project, projects: projects.map(p => p.id === existing.id ? project : p) };
    }
    const project: StudioProject = {
        id: crypto.randomUUID(),
        name: nextStudioDefaultName(projects.map(p => p.name), DEFAULT_STUDIO_PROJECT_NAME),
        canvasIds: [canvasId],
        collapsed: false,
    };
    return { project, projects: [...projects, project] };
}

function parsePinnedCanvasIds(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const id of raw) {
        if (typeof id !== 'string' || !id || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    return ids;
}

export function parseStudioProjects(raw: string): StudioProject[] {
    return parseStudioProjectsFile(raw).projects;
}

export function parseStudioProjectsFile(raw: string): StudioProjectsFile {
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !Array.isArray(data.projects)) throw new Error('项目目录格式无法识别，请保留文件并检查');
    const projectIds = new Set<string>();
    const canvasIds = new Set<string>();
    const projects = data.projects.map((p: StudioProject) => {
        if (!p || typeof p.id !== 'string' || !p.id || projectIds.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || !Array.isArray(p.canvasIds)) throw new Error('项目目录数据不完整');
        projectIds.add(p.id);
        for (const id of p.canvasIds) {
            if (typeof id !== 'string' || !id || canvasIds.has(id)) throw new Error('画布归属数据不完整');
            canvasIds.add(id);
        }
        return { id: p.id, name: p.name, canvasIds: p.canvasIds, collapsed: p.collapsed === true, ...(p.pinned === true ? { pinned: true } : {}), ...(p.teaching === true ? { teaching: true } : {}) };
    });
    const canvasOrder = parsePinnedCanvasIds(data.canvasOrder);
    return { projects, pinnedCanvasIds: parsePinnedCanvasIds(data.pinnedCanvasIds), ...(canvasOrder.length ? { canvasOrder } : {}) };
}

export function reorderStudioProjects(
    projects: StudioProject[],
    fromId: string,
    toId: string,
    placement: 'before' | 'after',
): StudioProject[] {
    const visual = [...projects].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    const from = visual.findIndex((project) => project.id === fromId);
    const target = visual.findIndex((project) => project.id === toId);
    if (from < 0 || target < 0 || fromId === toId) return projects;
    if (!!visual[from].pinned !== !!visual[target].pinned) return projects;
    const next = visual.filter((project) => project.id !== fromId);
    let index = next.findIndex((project) => project.id === toId);
    if (placement === 'after') index += 1;
    next.splice(index, 0, visual[from]);
    return next;
}

export function togglePinnedCanvasId(ids: string[], id: string): string[] {
    if (!id) return ids;
    return ids.includes(id) ? ids.filter(item => item !== id) : [id, ...ids.filter(item => item !== id)];
}

export function pickStudioCanvases<T extends { id: string }>(rows: T[], ids: string[]): T[] {
    const byId = new Map(rows.map(row => [row.id, row]));
    return ids.flatMap(id => {
        const row = byId.get(id);
        return row ? [row] : [];
    });
}

export function sortStudioCanvases<T extends { id: string; updatedAt: number }>(rows: T[], pinnedCanvasIds: string[]): T[] {
    const rank = new Map(pinnedCanvasIds.map((id, index) => [id, index]));
    return [...rows].sort((a, b) => {
        const pinnedA = rank.has(a.id);
        const pinnedB = rank.has(b.id);
        if (pinnedA && pinnedB) return rank.get(a.id)! - rank.get(b.id)!;
        if (pinnedA) return -1;
        if (pinnedB) return 1;
        return b.updatedAt - a.updatedAt;
    });
}

export function reconcileStudioCanvasOrder(rows: { id: string; updatedAt: number }[], order: string[]): string[] {
    const known = new Set(order);
    return [...sortStudioCanvases(rows.filter(row => !known.has(row.id)), []).map(row => row.id), ...order];
}

/** 首页沿用侧栏的置顶、归档分组和组内顺序，不受文件夹折叠影响。 */
export function sortStudioHomeCanvases<T extends { id: string; updatedAt: number }>(rows: T[], file: StudioProjectsFile): T[] {
    const pinned = new Set(file.pinnedCanvasIds);
    const assigned = new Set(file.projects.flatMap(project => project.canvasIds));
    const ordered = sortStudioCanvases(rows.filter(row => !pinned.has(row.id)), reconcileStudioCanvasOrder(rows, file.canvasOrder || []));
    const folders = [...file.projects].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    return [
        ...pickStudioCanvases(rows, file.pinnedCanvasIds),
        ...folders.flatMap(project => ordered.filter(row => project.canvasIds.includes(row.id))),
        ...ordered.filter(row => !assigned.has(row.id)),
    ];
}

export function reorderStudioCanvasOrder(
    rows: { id: string; updatedAt: number }[], order: string[], fromId: string, toId: string, placement: 'before' | 'after',
): string[] {
    const ids = sortStudioCanvases(rows, order).map(row => row.id);
    if (fromId === toId || !ids.includes(fromId) || !ids.includes(toId)) return order;
    const next = ids.filter(id => id !== fromId);
    next.splice(next.indexOf(toId) + (placement === 'after' ? 1 : 0), 0, fromId);
    return next;
}

const EMPTY_STUDIO_PROJECTS_FILE: StudioProjectsFile = { projects: [], pinnedCanvasIds: [] };

export async function readStudioProjectsFile(includeHidden = false): Promise<StudioProjectsFile> {
    if (!localCacheManager.isAvailable()) return EMPTY_STUDIO_PROJECTS_FILE;
    const base = localCacheManager.getDirectoryPathTauri();
    let raw: string;
    if (base) {
        const path = `${formatProjectManagementFullPath(base)}/${FILE}`;
        if (!await exists(path)) return EMPTY_STUDIO_PROJECTS_FILE;
        raw = new TextDecoder().decode(await readFile(path));
    } else {
        const handle = localCacheManager.getDirectoryHandle();
        if (!handle) throw new Error('请重新授权本地存储目录');
        try {
            const root = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME);
            raw = await (await (await root.getFileHandle(FILE)).getFile()).text();
        } catch (error) {
            if ((error as Error).name === 'NotFoundError') return EMPTY_STUDIO_PROJECTS_FILE;
            throw error;
        }
    }
    const result = parseStudioProjectsFile(raw);
    if (includeHidden || !isTeachingMode()) return result;
    return { projects: result.projects.filter(isTeachingVisible).map(project => ({ ...project, canvasIds: project.canvasIds.filter(isTeachingProjectId) })), pinnedCanvasIds: result.pinnedCanvasIds.filter(isTeachingProjectId), canvasOrder: result.canvasOrder?.filter(isTeachingProjectId) };
}

export async function readStudioProjects(): Promise<StudioProject[]> {
    return (await readStudioProjectsFile()).projects;
}

export async function writeStudioProjects(projects: StudioProject[], pinnedCanvasIds: string[] = [], canvasOrder: string[] = []): Promise<void> {
    if (!localCacheManager.isAvailable()) throw new Error('请先在本地存储管理中启用并授权资源缓存目录');
    if (isTeachingMode()) {
        const previous = await readStudioProjectsFile(true);
        projects = projects.map(project => ({ ...project, canvasIds: [...(previous.projects.find(old => old.id === project.id)?.canvasIds || []).filter(id => !isTeachingProjectId(id)), ...project.canvasIds] }));
        projects = mergeTeachingRecords(previous.projects, markTeachingRecords(projects, previous.projects));
        pinnedCanvasIds = [...previous.pinnedCanvasIds.filter(id => !isTeachingProjectId(id)), ...pinnedCanvasIds];
        canvasOrder = [...(previous.canvasOrder || []).filter(id => !isTeachingProjectId(id)), ...canvasOrder];
    }
    const pins = parsePinnedCanvasIds(pinnedCanvasIds);
    const order = parsePinnedCanvasIds(canvasOrder);
    const body = JSON.stringify({ version: 1, projects, ...(pins.length ? { pinnedCanvasIds: pins } : {}), ...(order.length ? { canvasOrder: order } : {}) }, null, 2);
    parseStudioProjectsFile(body);
    await ensureProjectManagementRootExists();
    const base = localCacheManager.getDirectoryPathTauri();
    if (base) {
        await invoke('write_text_file_atomic', { path: `${formatProjectManagementFullPath(base)}/${FILE}`, body });
    } else {
        const handle = localCacheManager.getDirectoryHandle();
        if (!handle) throw new Error('请重新授权本地存储目录');
        const root = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME);
        const stream = await (await root.getFileHandle(FILE, { create: true })).createWritable();
        try { await stream.write(body); await stream.close(); }
        catch (error) { await stream.abort().catch(() => {}); throw error; }
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(STUDIO_PROJECTS_CHANGED_EVENT));
}

export function adoptUnassignedCanvases(projects: StudioProject[], canvasIds: string[], name: string, pinned = false): StudioProject[] {
    const ids = [...new Set(canvasIds.filter(Boolean))];
    if (!ids.length) return projects;
    const taken = new Set(projects.flatMap(project => project.canvasIds));
    if (ids.some(id => taken.has(id))) throw new Error('画布已经在其他项目里');
    const project: StudioProject = {
        id: crypto.randomUUID(),
        name: name.trim() || '未归档画布',
        canvasIds: ids,
        collapsed: false,
        ...(pinned ? { pinned: true } : {}),
    };
    return [...projects, project];
}

export function moveStudioCanvas(projects: StudioProject[], canvasId: string, targetId: string): StudioProject[] {
    if (targetId && !projects.some(p => p.id === targetId)) throw new Error('目标项目不存在');
    return projects.map(p => ({ ...p, canvasIds: [...p.canvasIds.filter(id => id !== canvasId), ...(p.id === targetId ? [canvasId] : [])] }));
}

export async function createStudioProjectCanvas(name: string): Promise<string> {
    const id = generateProjectId();
    const payload: ProjectPayload = { __snapshotId: crypto.randomUUID(), nodes: [], connections: [], groups: [], view: { x: 0, y: 0, zoom: 1 }, canvasTextBoxes: [], canvasDoodleStrokes: [] };
    await saveProject(id, name.trim() || DEFAULT_STUDIO_CANVAS_NAME, JSON.stringify(payload), 0);
    return id;
}

/** 已有项目时，把新建画布归进该项目。没有项目则保持未归档，不另开项目文件夹。 */
export async function assignCanvasToExistingProject(canvasId: string): Promise<boolean> {
    const id = canvasId.trim();
    if (!id) return false;
    const file = await readStudioProjectsFile();
    if (!file.projects.length || file.projects.some(project => project.canvasIds.includes(id))) return false;
    const { projects } = appendStudioWorkspace(file.projects, id);
    await writeStudioProjects(projects, file.pinnedCanvasIds, file.canvasOrder);
    return true;
}

export async function createStudioWorkspaceWithCanvas(): Promise<{ canvasId: string; canvasName: string; project: StudioProject }> {
    const file = await readStudioProjectsFile();
    const canvasName = DEFAULT_STUDIO_CANVAS_NAME;
    const canvasId = await createStudioProjectCanvas(canvasName);
    const { project, projects } = appendStudioWorkspace(file.projects, canvasId);
    await writeStudioProjects(projects, file.pinnedCanvasIds, file.canvasOrder);
    return { canvasId, canvasName, project };
}
