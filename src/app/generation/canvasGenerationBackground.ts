import type { CanvasNode } from '../../types';
import type { ProjectPayload } from '../projectPersistence/projectTypes';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { hasCanvasGenerationOutput } from '../../utils/resolveNodeReferenceUrl';
import { mergeGenerationRunningNode, mergeGenerationTerminalNode } from './generationNodePatch';
import { setStudioBusy } from '../studioShell/studioActivity';

type ProjectBinding = { id: string | null; name: string | null; snapshotId: string | null };
type Parked = { projectId: string; projectName: string; snapshotId: string; nodeCount: number; node: CanvasNode;
    saving?: Promise<void>; saveError?: string };
type LiveApply = (projectId: string, nodeId: string, patch: Partial<CanvasNode>) => void;
export type BackgroundCanvasTask = { status: 'running' } | { status: 'completed' | 'failed'; taskId: string | null; error?: string };

let current: ProjectBinding = { id: null, name: null, snapshotId: null };
let liveReady = true;
const parked = new Map<string, Parked>();
const nodeProject = new Map<string, string>();
const outcomes = new Map<string, Exclude<BackgroundCanvasTask, { status: 'running' }>>();
const nodeKey = (projectId: string, nodeId: string) => JSON.stringify([projectId, nodeId]);
let liveApply: LiveApply | null = null;
let persistImpl: (entry: Parked) => Promise<void> = persistParkedNode;

function cloneNode(node: CanvasNode): CanvasNode {
    if (typeof structuredClone === 'function') {
        try { return structuredClone(node); } catch { /* Settings can hold non-cloneable fields. */ }
    }
    return { ...node, settings: node.settings ? { ...node.settings } : undefined };
}

function isTerminal(patch: Partial<CanvasNode>): boolean {
    return patch.isGenerating === false || patch.settings?.isGenerating === false;
}

function projectStillBusy(projectId: string): boolean {
    for (const id of nodeProject.values()) if (id === projectId) return true;
    return false;
}

async function persistParkedNode(entry: Parked): Promise<void> {
    const { persistProjectDelta } = await import('../projectPersistence/persistProjectDelta');
    const baseSnapshotId = entry.snapshotId || await establishLegacySnapshot(entry);
    await persistProjectDelta({
        projectId: entry.projectId,
        projectName: entry.projectName,
        baseSnapshotId,
        delta: { upserts: [entry.node], deletedIds: [], nodeCount: entry.nodeCount },
    });
}

/** Old projects acquire the same base identity as a regular compact save. */
export async function establishLegacySnapshot(entry: Pick<Parked, 'projectId' | 'projectName'>): Promise<string> {
    const { enqueueAutosaveWrite } = await import('../../utils/autosaveWriteQueue');
    const { getProjectPayload, saveProject } = await import('../../utils/projectStore');
    const { createProjectSnapshotId } = await import('../../utils/projectAutosavePatch');
    return enqueueAutosaveWrite(async () => {
        const raw = await getProjectPayload(entry.projectId);
        if (!raw) throw new Error('找不到原画布快照');
        const payload = JSON.parse(raw) as ProjectPayload;
        if (payload.__snapshotId) return payload.__snapshotId;
        payload.__snapshotId = createProjectSnapshotId();
        await saveProject(entry.projectId, entry.projectName, JSON.stringify(payload), payload.nodes.length);
        return payload.__snapshotId;
    });
}

export function bindStudioCanvasProject(meta: ProjectBinding, ready = true): void {
    liveReady = ready;
    current = { id: meta.id, name: meta.name, snapshotId: meta.snapshotId };
}

export function readStudioCanvasProjectId(): string | null {
    return current.id;
}

/** Keep in-flight nodes when the live document is about to be replaced. */
export function parkStudioCanvasGeneration(nodes: readonly CanvasNode[]): void {
    liveReady = false;
    const projectId = current.id;
    if (!projectId) return;
    for (const node of nodes) {
        if (!node?.id) continue;
        const owner = nodeProject.get(node.id);
        if (owner ? owner !== projectId : !taskRuntimeStore.getNodeGeneratingSnapshot(node.id)) continue;
        const key = nodeKey(projectId, node.id);
        const entry = parked.get(key);
        // A reopened canvas may leave again before the original result has reached disk.
        if (entry?.saving || entry?.saveError) continue;
        parkStudioCanvasNode({ projectId, projectName: current.name || '未命名画布',
            snapshotId: current.snapshotId || '', nodeCount: nodes.length, node });
    }
}

export function parkStudioCanvasNode(entry: Omit<Parked, 'saving' | 'saveError'>) {
    const { projectId, node } = entry;
    trackStudioCanvasNode(node.id, true, projectId);
    parked.set(nodeKey(projectId, node.id), { ...entry, node: cloneNode(node) });
}

export function isStudioCanvasProjectLive(projectId: string): boolean {
    return liveReady && current.id === projectId;
}

/** Reconcile the saved count/metadata after an agent adds nodes while other jobs are still running. */
export function updateStudioCanvasBackgroundMetadata(projectId: string, projectName: string, snapshotId: string, nodeCount: number) {
    for (const entry of parked.values()) {
        if (entry.projectId !== projectId) continue;
        Object.assign(entry, { projectName, snapshotId, nodeCount });
    }
}

export function isStudioCanvasParked(nodeId: string, projectId = current.id): boolean {
    const entry = projectId ? parked.get(nodeKey(projectId, nodeId)) : undefined;
    return !!entry && !entry.saveError;
}

export function studioCanvasNodeStillRunning(nodeId: string, presentOnLiveCanvas: boolean, projectId = current.id): boolean {
    const owner = projectId ?? nodeProject.get(nodeId) ?? current.id;
    return (current.id === owner && presentOnLiveCanvas) || isStudioCanvasParked(nodeId, owner);
}

/**
 * 关闭画布会把当前节点列表清空，但挂起的任务还在原项目上。
 * present 为 null 表示列表还没就绪，不能当成删除。
 */
export function generationPollTreatsNodeAsDeleted(
    nodeId: string,
    presentOnLiveCanvas: boolean | null,
    pollingCancelled: boolean,
    projectId = current.id,
): boolean {
    if (pollingCancelled) return true;
    if (presentOnLiveCanvas === null) return false;
    return !studioCanvasNodeStillRunning(nodeId, presentOnLiveCanvas, projectId);
}

export function trackStudioCanvasNode(nodeId: string, active: boolean, projectId = current.id, published?: CanvasNode): void {
    const id = String(nodeId || '');
    if (!id || !projectId) return;
    const key = nodeKey(projectId, id);
    if (active) {
        nodeProject.set(id, projectId);
        if (parked.get(key)?.saveError) parked.delete(key);
        outcomes.delete(key);
        setStudioBusy('canvas', projectId, true);
        return;
    }
    if (published) recordOutcome(key, published, taskRuntimeStore.getNodeSnapshot(id).taskId);
    if (nodeProject.get(id) === projectId) nodeProject.delete(id);
    if (!projectStillBusy(projectId)) setStudioBusy('canvas', projectId, false);
}

function recordOutcome(key: string, node: CanvasNode, taskId: string | null, saveError?: string) {
    const error = saveError || node.errorMsg || (typeof node.settings?.error === 'string' ? node.settings.error : undefined) ||
        (!hasCanvasGenerationOutput(node) ? 'no_new_output: 节点没有可核验的生成结果' : undefined);
    outcomes.set(key, { taskId, status: error ? 'failed' : 'completed', error });
    if (outcomes.size > 256) outcomes.delete(outcomes.keys().next().value!);
}

export function readStudioCanvasBackgroundTask(projectId: string | null, nodeId: string): BackgroundCanvasTask | undefined {
    if (!projectId) return;
    const key = nodeKey(projectId, nodeId);
    const outcome = outcomes.get(key);
    if (outcome?.status === 'completed' && outcome.taskId) {
        const task = taskRuntimeStore.getTaskSnapshot(outcome.taskId);
        if (task?.status === 'generating') return { status: 'running' };
        if (task?.status === 'failed') return { ...outcome, status: 'failed', error: task.errorMsg };
    }
    return outcome ?? (parked.has(key) ? { status: 'running' } : undefined);
}

export function writeStudioCanvasBackground(projectId: string | null, nodeId: string, patch: Partial<CanvasNode>,
    accept?: (node: CanvasNode) => boolean): boolean {
    projectId ??= nodeProject.get(nodeId) ?? null;
    if (!projectId) return false;
    const key = nodeKey(projectId, nodeId);
    const entry = parked.get(key);
    if (!entry || entry.saving || entry.saveError || (accept && !accept(entry.node))) return false;
    const terminal = isTerminal(patch);
    entry.node = terminal
        ? mergeGenerationTerminalNode(entry.node, patch)
        : mergeGenerationRunningNode(entry.node, patch, true);
    if (liveReady && current.id === projectId) liveApply?.(projectId, nodeId, patch);
    if (terminal) {
        const { taskId } = taskRuntimeStore.getNodeSnapshot(nodeId);
        entry.saving = Promise.resolve().then(() => persistImpl(entry)).catch(cause => {
            entry.saveError = `background_save_failed: 生成已结束，写入原画布失败（${String(cause)}）`;
            console.error('[CanvasGeneration]', entry.saveError);
        }).then(() => {
            if (parked.get(key) !== entry) return;
            if (!entry.saveError) parked.delete(key);
            recordOutcome(key, entry.node, taskId, entry.saveError);
            trackStudioCanvasNode(nodeId, false, entry.projectId);
        });
    }
    return true;
}

/** Capture running entries before reading disk, in case one finishes during the open. */
export function captureStudioCanvasBackground(projectId: string) {
    const captured = [...parked.values()].filter(entry => entry.projectId === projectId);
    return (nodes: CanvasNode[]): CanvasNode[] => {
        const overrides = new Map<string, CanvasNode>();
        for (const entry of captured) overrides.set(entry.node.id, entry.node);
        for (const entry of parked.values()) {
            if (entry.projectId === projectId) overrides.set(entry.node.id, entry.node);
        }
        return overrides.size ? nodes.map(node => overrides.get(node.id) ?? node) : nodes;
    };
}

export function discardStudioCanvasNode(nodeId: string): void {
    const projectId = current.id;
    if (!projectId) return;
    const key = nodeKey(projectId, nodeId);
    // The current save, if any, must still be awaited before deleting the project.
    if (!parked.get(key)?.saving) parked.delete(key);
    trackStudioCanvasNode(nodeId, false, projectId);
}

export async function discardStudioCanvasBackground(projectId: string): Promise<void> {
    const saving: Promise<void>[] = [];
    for (const [key, entry] of parked) {
        if (entry.projectId !== projectId) continue;
        if (entry.saving) saving.push(entry.saving);
        parked.delete(key);
        trackStudioCanvasNode(entry.node.id, false, projectId);
    }
    await Promise.all(saving);
}

export function registerStudioCanvasLiveApply(apply: LiveApply): () => void {
    liveApply = apply;
    return () => { if (liveApply === apply) liveApply = null; };
}

export function setStudioCanvasBackgroundPersistForTests(persist: (entry: Parked) => Promise<void>): void {
    persistImpl = persist;
}

export function resetStudioCanvasBackgroundForTests(): void {
    parked.clear();
    outcomes.clear();
    liveReady = true;
    nodeProject.clear();
    liveApply = null;
    current = { id: null, name: null, snapshotId: null };
    persistImpl = persistParkedNode;
}
