/**
 * Production Run 持久化执行记录与断点恢复。
 * 只存 ids / 状态 / 摘要，不存媒体、完整 prompt、金额或 Token。
 */

import type { SafeCanvasAgentState } from './canvasAgentBridgeState';
import { normalizeCanvasAgentImageDesign, type CanvasAgentImageDesign, type CanvasAgentImageRevision } from './canvasAgentImageDesign';
import type { AgentNodeIdContext } from './canvasAgentNodeIdResolve';
import {
    normalizeProductionRun,
    updateProductionRunStatus,
    type ProductionPendingToolCall,
    type ProductionRun,
} from './productionRun';
import {
    clearMigratedProductionLegacyState,
    getPreloadedProductionState,
    persistProductionState,
    resetProductionStateDomainCacheForTests,
} from './productionStateSqlite';

export type { ProductionPendingToolCall };

export const PRODUCTION_RUN_CHECKPOINT_LS_KEY = 'qiaodoumayi_production_run_checkpoints_v1';

export const ABORTED_BEFORE_DISPATCH = 'ABORTED_BEFORE_DISPATCH' as const;

export type ProductionActionReceiptStatus =
    | 'started'
    | 'succeeded'
    | 'failed'
    | 'aborted_before_dispatch';

export type ProductionCompactExecuteResult = {
    ok: boolean;
    error?: string;
    nodeId?: string;
    submittedNodeIds?: string[];
    referenceBindings?: Array<{ nodeId: string; role: string; refId?: string }>;
    design?: CanvasAgentImageDesign;
    revisionOf?: CanvasAgentImageRevision;
    nodeIds?: string[];
    affectedNodeIds?: string[];
    beforeRevision?: number;
    afterRevision?: number;
    reused?: boolean;
    noChange?: boolean;
    hint?: string;
};

export type ProductionActionReceipt = {
    requestId: string;
    actionId?: string;
    actionKey?: string;
    runId: string;
    projectId: string | null;
    tool: string;
    action: string;
    status: ProductionActionReceiptStatus;
    startedAt: number;
    finishedAt?: number;
    result?: ProductionCompactExecuteResult;
    nodeIds?: string[];
    submittedNodeIds?: string[];
    error?: string;
    beforeRevision?: number;
    afterRevision?: number;
};

export type ProductionNodeIdContextSnapshot = {
    lastNodeId?: string;
    lastGenNodeId?: string;
    lastInputNodeId?: string;
    createdNodeIds: string[];
    createdGenNodeIds: string[];
    createdInputImageNodeIds: string[];
    inputImageNodeIdByIndex: Record<number, string>;
    promptByNodeId: Record<string, string>;
    promptNodeIdsThisTurn: string[];
};

export type ProductionRunCheckpoint = {
    version: 1;
    runId: string;
    projectId: string | null;
    sessionId: string;
    savedAt: number;
    canvasStateVersion: number;
    run: ProductionRun;
    nodeIdContext: ProductionNodeIdContextSnapshot;
    receipts: ProductionActionReceipt[];
    pendingToolCalls: ProductionPendingToolCall[];
    completedTaskIds: string[];
    pendingTaskIds: string[];
};

type UnknownRecord = Record<string, unknown>;

const MAX_PROJECTS = 8;
const MAX_RECEIPTS = 240;
const MAX_PENDING = 48;
const MAX_PROMPT = 400;
const MAX_HINT = 240;

const ACTIVE_RUN_STATUSES = new Set([
    'queued', 'planning', 'waiting_approval', 'running', 'waiting_generation', 'reviewing', 'paused',
]);

const MUTATING_ACTIONS = new Set([
    'create_node',
    'gen_image',
    'create_gen_image',
    'create_image_series',
    'connect_nodes',
    'connect_multi_refs',
    'run_generation',
    'execute_node',
    'update_node',
    'delete_node',
    'cleanup_orphan_nodes',
    'batch_actions',
]);

type MemoryState = {
    byProject: Map<string, ProductionRunCheckpoint>;
    receipts: Map<string, ProductionActionReceipt>;
    receiptsByActionKey: Map<string, ProductionActionReceipt>;
};

const memory: MemoryState = {
    byProject: new Map(),
    receipts: new Map(),
    receiptsByActionKey: new Map(),
};

let hydratedFromDisk = false;
let memoryDisk: Record<string, unknown> = {};

function text(value: unknown, max = 240): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function stringList(value: unknown, max = 40): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((item) => text(item, 128)).filter(Boolean))].slice(0, max);
}

function finiteInt(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.floor(parsed) : fallback;
}

export function productionCheckpointProjectKey(projectId?: string | null): string {
    const id = text(projectId, 128);
    return id || '__unscoped__';
}

const VOLATILE_ACTION_KEY_FIELDS = new Set([
    'requestId', 'request_id', 'toolCallId', 'tool_call_id', 'startedAt', 'finishedAt',
    'timestamp', 'createdAt', 'updatedAt', 'now',
]);

function stableActionValue(value: unknown, seen: WeakSet<object>, depth = 0): unknown {
    if (depth > 12) return '[max-depth]';
    if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (typeof value === 'bigint') return value.toString();
    if (typeof value !== 'object') return String(value);
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    if (Array.isArray(value)) {
        const result = value.map((item) => stableActionValue(item, seen, depth + 1));
        seen.delete(value);
        return result;
    }
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
        if (VOLATILE_ACTION_KEY_FIELDS.has(key) || source[key] === undefined) continue;
        result[key] = stableActionValue(source[key], seen, depth + 1);
    }
    seen.delete(value);
    return result;
}

function hashActionValue(value: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
}

/** Stable across app/model restarts; stores only a hash, never the full prompt payload. */
export function buildProductionActionKey(input: {
    runId: string;
    projectId?: string | null;
    action: string;
    payload?: Record<string, unknown>;
}): string {
    const runId = text(input.runId, 128);
    const action = text(input.action, 80);
    if (!runId || !action) return '';
    const identity = action === 'gen_image' && text(input.payload?.taskKey, 128)
        ? { taskKey: text(input.payload?.taskKey, 128) } : input.payload ?? {};
    const canonical = JSON.stringify(stableActionValue(identity, new WeakSet()));
    return [
        'production-action-v1',
        productionCheckpointProjectKey(input.projectId),
        runId,
        action,
        hashActionValue(canonical),
    ].join(':');
}

export function compactProductionExecuteResult(
    result: Partial<ProductionCompactExecuteResult> | null | undefined,
): ProductionCompactExecuteResult | undefined {
    if (!result) return undefined;
    return {
        ok: result.ok !== false,
        design: normalizeCanvasAgentImageDesign(result.design),
        revisionOf: result.revisionOf ? { nodeId: text(result.revisionOf.nodeId, 128), imageRevision: text(result.revisionOf.imageRevision, 128) } : undefined,
        referenceBindings: result.referenceBindings?.slice(0, 4).map((ref) => ({
            nodeId: text(ref.nodeId, 128), role: text(ref.role, 32), refId: text(ref.refId, 32) || undefined,
        })),
        error: text(result.error, 300) || undefined,
        nodeId: text(result.nodeId, 128) || undefined,
        submittedNodeIds: stringList(result.submittedNodeIds),
        nodeIds: stringList(result.nodeIds),
        affectedNodeIds: stringList(result.affectedNodeIds),
        beforeRevision: Number.isFinite(Number(result.beforeRevision)) ? Number(result.beforeRevision) : undefined,
        afterRevision: Number.isFinite(Number(result.afterRevision)) ? Number(result.afterRevision) : undefined,
        reused: result.reused === true,
        noChange: result.noChange === true,
        hint: text(result.hint, MAX_HINT) || undefined,
    };
}

export function snapshotAgentNodeIdContext(
    context?: AgentNodeIdContext | null,
): ProductionNodeIdContextSnapshot {
    const createdNodeIds = stringList(context?.createdNodeIds, 80);
    const createdGenNodeIds = stringList(context?.createdGenNodeIds, 80);
    const createdInputImageNodeIds = stringList(context?.createdInputImageNodeIds, 40);
    const promptSource = context?.promptByNodeId && typeof context.promptByNodeId === 'object'
        ? context.promptByNodeId
        : {};
    const keepPromptIds = new Set([
        ...createdNodeIds,
        ...createdGenNodeIds,
        ...stringList(context?.promptNodeIdsThisTurn, 40),
    ]);
    const promptByNodeId: Record<string, string> = {};
    for (const id of keepPromptIds) {
        const prompt = text(promptSource[id], MAX_PROMPT);
        if (prompt) promptByNodeId[id] = prompt;
    }
    const inputImageNodeIdByIndex: Record<number, string> = {};
    const rawIndex = context?.inputImageNodeIdByIndex && typeof context.inputImageNodeIdByIndex === 'object'
        ? context.inputImageNodeIdByIndex
        : {};
    for (const [key, value] of Object.entries(rawIndex)) {
        const index = Number(key);
        const nodeId = text(value, 128);
        if (Number.isInteger(index) && index > 0 && nodeId) inputImageNodeIdByIndex[index] = nodeId;
    }
    return {
        lastNodeId: text(context?.lastNodeId, 128) || undefined,
        lastGenNodeId: text(context?.lastGenNodeId, 128) || undefined,
        lastInputNodeId: text(context?.lastInputNodeId, 128) || undefined,
        createdNodeIds,
        createdGenNodeIds,
        createdInputImageNodeIds,
        inputImageNodeIdByIndex,
        promptByNodeId,
        promptNodeIdsThisTurn: stringList(context?.promptNodeIdsThisTurn, 40),
    };
}

export function applyNodeIdContextSnapshot(
    target: AgentNodeIdContext,
    snapshot?: ProductionNodeIdContextSnapshot | null,
): AgentNodeIdContext {
    if (!snapshot) return target;
    const mergeIds = (into: string[], extra: string[]) => {
        for (const id of extra) {
            if (id && !into.includes(id)) into.push(id);
        }
    };
    mergeIds(target.createdNodeIds, snapshot.createdNodeIds);
    mergeIds(target.createdGenNodeIds, snapshot.createdGenNodeIds);
    mergeIds(target.createdInputImageNodeIds, snapshot.createdInputImageNodeIds);
    mergeIds(target.promptNodeIdsThisTurn, snapshot.promptNodeIdsThisTurn);
    target.lastNodeId = snapshot.lastNodeId || target.lastNodeId;
    target.lastGenNodeId = snapshot.lastGenNodeId || target.lastGenNodeId;
    target.lastInputNodeId = snapshot.lastInputNodeId || target.lastInputNodeId;
    target.inputImageNodeIdByIndex = {
        ...target.inputImageNodeIdByIndex,
        ...snapshot.inputImageNodeIdByIndex,
    };
    target.promptByNodeId = {
        ...target.promptByNodeId,
        ...snapshot.promptByNodeId,
    };
    return target;
}

function normalizePendingToolCall(value: unknown): ProductionPendingToolCall | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as UnknownRecord;
    const toolCallId = text(raw.toolCallId, 160);
    const tool = text(raw.tool, 80);
    if (!toolCallId || !tool) return null;
    const abortReason = raw.abortReason === ABORTED_BEFORE_DISPATCH || raw.abortReason === 'interrupted'
        ? raw.abortReason
        : undefined;
    return {
        toolCallId,
        tool,
        action: text(raw.action, 80) || undefined,
        summary: text(raw.summary, 300) || tool,
        abortReason,
    };
}

function normalizeReceipt(value: unknown): ProductionActionReceipt | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as UnknownRecord;
    const requestId = text(raw.requestId, 200);
    const runId = text(raw.runId, 128);
    const action = text(raw.action, 80);
    if (!requestId || !runId || !action) return null;
    const statusRaw = String(raw.status || '');
    const status: ProductionActionReceiptStatus =
        statusRaw === 'succeeded' || statusRaw === 'failed' || statusRaw === 'aborted_before_dispatch'
            ? statusRaw
            : 'started';
    const result = compactProductionExecuteResult(
        raw.result && typeof raw.result === 'object'
            ? raw.result as ProductionCompactExecuteResult
            : undefined,
    );
    return {
        requestId,
        actionId: text(raw.actionId, 160) || undefined,
        actionKey: text(raw.actionKey, 240) || undefined,
        runId,
        projectId: text(raw.projectId, 128) || null,
        tool: text(raw.tool, 80) || 'execute_canvas_action',
        action,
        status,
        startedAt: finiteInt(raw.startedAt, Date.now()),
        finishedAt: Number.isFinite(Number(raw.finishedAt)) ? Number(raw.finishedAt) : undefined,
        result,
        nodeIds: stringList(raw.nodeIds),
        submittedNodeIds: stringList(raw.submittedNodeIds),
        error: text(raw.error, 300) || undefined,
        beforeRevision: Number.isFinite(Number(raw.beforeRevision)) ? Number(raw.beforeRevision) : undefined,
        afterRevision: Number.isFinite(Number(raw.afterRevision)) ? Number(raw.afterRevision) : undefined,
    };
}

export function normalizeProductionRunCheckpoint(value: unknown): ProductionRunCheckpoint | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as UnknownRecord;
    const run = normalizeProductionRun(raw.run);
    if (!run) return null;
    const receipts = (Array.isArray(raw.receipts) ? raw.receipts : [])
        .map(normalizeReceipt)
        .filter((item): item is ProductionActionReceipt => Boolean(item))
        .slice(-MAX_RECEIPTS);
    const pendingToolCalls = (Array.isArray(raw.pendingToolCalls) ? raw.pendingToolCalls : [])
        .map(normalizePendingToolCall)
        .filter((item): item is ProductionPendingToolCall => Boolean(item))
        .slice(0, MAX_PENDING);
    const nodeSnapshot = snapshotAgentNodeIdContext(
        raw.nodeIdContext && typeof raw.nodeIdContext === 'object'
            ? raw.nodeIdContext as AgentNodeIdContext
            : undefined,
    );
    return {
        version: 1,
        runId: text(raw.runId, 128) || run.id,
        projectId: raw.projectId == null || text(raw.projectId, 128) === ''
            ? run.projectId
            : text(raw.projectId, 128),
        sessionId: text(raw.sessionId, 128),
        savedAt: finiteInt(raw.savedAt, Date.now()),
        canvasStateVersion: finiteInt(raw.canvasStateVersion, run.currentStateVersion),
        run,
        nodeIdContext: nodeSnapshot,
        receipts,
        pendingToolCalls,
        completedTaskIds: stringList(raw.completedTaskIds, 48),
        pendingTaskIds: stringList(raw.pendingTaskIds, 48),
    };
}

function normalizeDiskMap(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: Record<string, unknown> = {};
    for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
        const checkpoint = normalizeProductionRunCheckpoint(rawValue);
        if (!checkpoint) continue;
        const key = productionCheckpointProjectKey(checkpoint.projectId) || rawKey;
        const previous = normalizeProductionRunCheckpoint(result[key]);
        if (!previous || checkpoint.savedAt >= previous.savedAt) result[key] = checkpoint;
    }
    return result;
}

function readLegacyDiskMap(): Record<string, unknown> {
    try {
        if (typeof localStorage !== 'undefined') {
            const raw = localStorage.getItem(PRODUCTION_RUN_CHECKPOINT_LS_KEY);
            if (raw) {
                const parsed = normalizeDiskMap(JSON.parse(raw));
                memoryDisk = parsed;
                return parsed;
            }
        }
    } catch {
        /* fall through to memory disk */
    }
    return { ...memoryDisk };
}

function readDiskMap(): Record<string, unknown> {
    const sqlite = getPreloadedProductionState<unknown>('run_checkpoints');
    if (sqlite.ready && sqlite.value !== null) {
        clearMigratedProductionLegacyState(PRODUCTION_RUN_CHECKPOINT_LS_KEY);
        memoryDisk = normalizeDiskMap(sqlite.value);
        return { ...memoryDisk };
    }
    const legacy = readLegacyDiskMap();
    if (sqlite.ready) persistProductionState('run_checkpoints', PRODUCTION_RUN_CHECKPOINT_LS_KEY, legacy);
    return legacy;
}

function writeDiskMap(map: Record<string, unknown>): void {
    memoryDisk = normalizeDiskMap(map);
    persistProductionState('run_checkpoints', PRODUCTION_RUN_CHECKPOINT_LS_KEY, memoryDisk);
}

function hydrateMemoryFromDisk(): void {
    if (hydratedFromDisk) return;
    hydratedFromDisk = true;
    const disk = readDiskMap();
    for (const [key, value] of Object.entries(disk)) {
        const checkpoint = normalizeProductionRunCheckpoint(value);
        if (!checkpoint) continue;
        memory.byProject.set(key, checkpoint);
        for (const receipt of checkpoint.receipts) {
            memory.receipts.set(receipt.requestId, receipt);
            if (receipt.actionKey) {
                const previous = memory.receiptsByActionKey.get(receipt.actionKey);
                if (!previous || receipt.status === 'succeeded' || previous.status !== 'succeeded') {
                    memory.receiptsByActionKey.set(receipt.actionKey, receipt);
                }
            }
        }
    }
}

function persistProjectCheckpoint(checkpoint: ProductionRunCheckpoint): void {
    const key = productionCheckpointProjectKey(checkpoint.projectId);
    const disk = readDiskMap();
    disk[key] = checkpoint;
    const keys = Object.keys(disk);
    if (keys.length > MAX_PROJECTS) {
        const ranked = keys
            .map((item) => {
                const savedAt = finiteInt((disk[item] as UnknownRecord | undefined)?.savedAt, 0);
                return { item, savedAt };
            })
            .sort((a, b) => a.savedAt - b.savedAt);
        for (const stale of ranked.slice(0, keys.length - MAX_PROJECTS)) {
            delete disk[stale.item];
            memory.byProject.delete(stale.item);
        }
    }
    writeDiskMap(disk);
}

export function resetProductionRunCheckpointsForTests(): void {
    memory.byProject.clear();
    memory.receipts.clear();
    memory.receiptsByActionKey.clear();
    memoryDisk = {};
    hydratedFromDisk = true;
    resetProductionStateDomainCacheForTests('run_checkpoints');
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(PRODUCTION_RUN_CHECKPOINT_LS_KEY);
        }
    } catch {
        /* ignore */
    }
}

export function simulateProductionCheckpointReloadForTests(): void {
    memory.byProject.clear();
    memory.receipts.clear();
    memory.receiptsByActionKey.clear();
    hydratedFromDisk = false;
}

export function getProductionActionReceipt(requestId?: string | null): ProductionActionReceipt | null {
    const id = text(requestId, 200);
    if (!id) return null;
    hydrateMemoryFromDisk();
    return memory.receipts.get(id) ?? null;
}

export function getProductionActionReceiptByKey(actionKey?: string | null): ProductionActionReceipt | null {
    const key = text(actionKey, 240);
    if (!key) return null;
    hydrateMemoryFromDisk();
    return memory.receiptsByActionKey.get(key) ?? null;
}

export function loadProductionRunCheckpoint(projectId?: string | null): ProductionRunCheckpoint | null {
    hydrateMemoryFromDisk();
    return memory.byProject.get(productionCheckpointProjectKey(projectId)) ?? null;
}

export function clearProductionRunCheckpoint(projectId?: string | null): void {
    hydrateMemoryFromDisk();
    const key = productionCheckpointProjectKey(projectId);
    const existing = memory.byProject.get(key);
    if (existing) {
        for (const receipt of existing.receipts) {
            memory.receipts.delete(receipt.requestId);
            if (receipt.actionKey && memory.receiptsByActionKey.get(receipt.actionKey)?.requestId === receipt.requestId) {
                memory.receiptsByActionKey.delete(receipt.actionKey);
            }
        }
        memory.byProject.delete(key);
    }
    const disk = readDiskMap();
    delete disk[key];
    writeDiskMap(disk);
}

function mergeReceipt(
    previous: ProductionActionReceipt | undefined,
    next: ProductionActionReceipt,
): ProductionActionReceipt {
    if (!previous || previous.projectId !== next.projectId || previous.runId !== next.runId) return next;
    if (previous.status === 'succeeded' && next.status !== 'succeeded') return previous;
    return {
        ...previous,
        ...next,
        result: next.result ?? previous.result,
        nodeIds: next.nodeIds?.length ? next.nodeIds : previous.nodeIds,
        submittedNodeIds: next.submittedNodeIds?.length ? next.submittedNodeIds : previous.submittedNodeIds,
        startedAt: previous.startedAt || next.startedAt,
    };
}

export function upsertProductionActionReceipt(receipt: ProductionActionReceipt): ProductionActionReceipt {
    hydrateMemoryFromDisk();
    const requestId = text(receipt.requestId, 200);
    if (!requestId) return receipt;
    const merged = mergeReceipt(memory.receipts.get(requestId), { ...receipt, requestId });
    memory.receipts.set(requestId, merged);
    if (merged.actionKey) {
        const previousByKey = memory.receiptsByActionKey.get(merged.actionKey);
        if (!previousByKey || merged.status === 'succeeded' || previousByKey.status !== 'succeeded') {
            memory.receiptsByActionKey.set(merged.actionKey, merged);
        }
    }
    const checkpoint = memory.byProject.get(productionCheckpointProjectKey(merged.projectId));
    if (checkpoint && checkpoint.runId === merged.runId) {
        const receipts = [
            ...checkpoint.receipts.filter((item) => item.requestId !== requestId),
            merged,
        ].slice(-MAX_RECEIPTS);
        const next: ProductionRunCheckpoint = {
            ...checkpoint,
            receipts,
            savedAt: Math.max(checkpoint.savedAt, merged.finishedAt ?? merged.startedAt),
        };
        memory.byProject.set(productionCheckpointProjectKey(next.projectId), next);
        persistProjectCheckpoint(next);
    }
    return merged;
}

export function saveProductionRunCheckpoint(input: {
    run: ProductionRun;
    sessionId?: string;
    canvasStateVersion?: number;
    nodeIdContext?: AgentNodeIdContext | ProductionNodeIdContextSnapshot | null;
    receipts?: ProductionActionReceipt[];
    pendingToolCalls?: ProductionPendingToolCall[];
    now?: number;
}): ProductionRunCheckpoint {
    hydrateMemoryFromDisk();
    const now = input.now ?? Date.now();
    const key = productionCheckpointProjectKey(input.run.projectId);
    const previous = memory.byProject.get(key);
    const sameRun = previous?.runId === input.run.id;
    const incomingReceipts = (input.receipts ?? []).map((item) => normalizeReceipt(item)).filter(
        (item): item is ProductionActionReceipt => Boolean(item),
    );
    const receiptsMap = new Map<string, ProductionActionReceipt>();
    if (sameRun) {
        for (const receipt of previous.receipts) receiptsMap.set(receipt.requestId, receipt);
    }
    for (const receipt of incomingReceipts) receiptsMap.set(receipt.requestId, receipt);
    for (const [requestId, receipt] of memory.receipts) {
        if (receipt.runId === input.run.id) receiptsMap.set(requestId, receipt);
    }
    const receipts = [...receiptsMap.values()]
        .sort((a, b) => a.startedAt - b.startedAt)
        .slice(-MAX_RECEIPTS);
    for (const receipt of receipts) {
        memory.receipts.set(receipt.requestId, receipt);
        if (receipt.actionKey) {
            const previousByKey = memory.receiptsByActionKey.get(receipt.actionKey);
            if (!previousByKey || receipt.status === 'succeeded' || previousByKey.status !== 'succeeded') {
                memory.receiptsByActionKey.set(receipt.actionKey, receipt);
            }
        }
    }

    const completedTaskIds = input.run.tasks
        .filter((task) => task.status === 'completed')
        .map((task) => task.id);
    const pendingTaskIds = input.run.tasks
        .filter((task) => task.status !== 'completed' && task.status !== 'blocked')
        .map((task) => task.id);
    const pendingToolCalls = (input.pendingToolCalls
        ?? (sameRun ? previous.pendingToolCalls : [])
        ?? [])
        .map(normalizePendingToolCall)
        .filter((item): item is ProductionPendingToolCall => Boolean(item))
        .slice(0, MAX_PENDING);
    const checkpoint: ProductionRunCheckpoint = {
        version: 1,
        runId: input.run.id,
        projectId: input.run.projectId,
        sessionId: text(input.sessionId, 128) || (sameRun ? previous.sessionId : ''),
        savedAt: now,
        canvasStateVersion: finiteInt(
            input.canvasStateVersion,
            input.run.currentStateVersion,
        ),
        run: input.run,
        nodeIdContext: snapshotAgentNodeIdContext(
            input.nodeIdContext as AgentNodeIdContext | undefined
                ?? (sameRun ? previous.nodeIdContext as AgentNodeIdContext : undefined),
        ),
        receipts,
        pendingToolCalls,
        completedTaskIds,
        pendingTaskIds,
    };
    checkpoint.run = { ...checkpoint.run, pendingToolCalls };
    memory.byProject.set(key, checkpoint);
    persistProjectCheckpoint(checkpoint);
    return checkpoint;
}

export function markReceiptAbortedBeforeDispatch(input: {
    requestId: string;
    runId: string;
    projectId?: string | null;
    tool?: string;
    action?: string;
    summary?: string;
    now?: number;
}): ProductionActionReceipt {
    const now = input.now ?? Date.now();
    const existing = getProductionActionReceipt(input.requestId);
    if (existing?.status === 'succeeded' || existing?.status === 'failed' || existing?.status === 'started') {
        return existing;
    }
    return upsertProductionActionReceipt({
        requestId: input.requestId,
        runId: input.runId,
        projectId: input.projectId ?? null,
        tool: input.tool || 'execute_canvas_action',
        action: input.action || 'unknown',
        status: 'aborted_before_dispatch',
        startedAt: now,
        finishedAt: now,
        error: ABORTED_BEFORE_DISPATCH,
    });
}

export function canvasHasNode(state: SafeCanvasAgentState, nodeId?: string | null): boolean {
    const id = text(nodeId, 128);
    return Boolean(id && state.nodes.some((node) => node.id === id));
}

export function canvasHasConnection(
    state: SafeCanvasAgentState,
    from?: string | null,
    to?: string | null,
): boolean {
    const fromId = text(from, 128);
    const toId = text(to, 128);
    if (!fromId || !toId) return false;
    return state.connections.some((connection) => connection.from === fromId && connection.to === toId);
}

export function canvasGenerationAlreadyCommitted(
    state: SafeCanvasAgentState,
    nodeId?: string | null,
): boolean {
    const id = text(nodeId, 128);
    if (!id) return false;
    const node = state.nodes.find((item) => item.id === id);
    if (!node) return false;
    if (node.isGenerating || node.hasOutput) return true;
    const task = state.generationTasks?.find((item) => item.nodeId === id);
    return task?.status === 'running' || task?.status === 'completed';
}

function receiptStillValidOnCanvas(
    receipt: ProductionActionReceipt,
    state: SafeCanvasAgentState,
): boolean {
    if (receipt.status !== 'succeeded') return receipt.status === 'aborted_before_dispatch';
    if (receipt.action === 'gen_image' || receipt.action === 'create_node' || receipt.action === 'create_gen_image') {
        const nodeId = receipt.result?.nodeId || receipt.nodeIds?.[0];
        return !nodeId || canvasHasNode(state, nodeId);
    }
    if (receipt.action === 'create_image_series') {
        const nodeIds = receipt.nodeIds ?? receipt.result?.nodeIds ?? [];
        return nodeIds.length === 0 || nodeIds.every((nodeId) => canvasHasNode(state, nodeId));
    }
    if (receipt.action === 'connect_nodes') {
        const nodeIds = receipt.nodeIds ?? receipt.result?.affectedNodeIds ?? [];
        if (nodeIds.length >= 2) return canvasHasConnection(state, nodeIds[0], nodeIds[1]);
        return true;
    }
    if (receipt.action === 'run_generation' || receipt.action === 'execute_node') {
        const nodeId = receipt.result?.nodeId || receipt.submittedNodeIds?.[0] || receipt.nodeIds?.[0];
        return !nodeId || canvasHasNode(state, nodeId);
    }
    if (receipt.action === 'update_node') {
        const nodeId = receipt.result?.nodeId || receipt.nodeIds?.[0];
        return !nodeId || canvasHasNode(state, nodeId);
    }
    if (receipt.action === 'delete_node') {
        const nodeIds = receipt.nodeIds ?? receipt.result?.affectedNodeIds ?? [];
        return nodeIds.length === 0 || nodeIds.every((nodeId) => !canvasHasNode(state, nodeId));
    }
    return true;
}

export function reconcileProductionCheckpointWithCanvas(
    checkpoint: ProductionRunCheckpoint,
    state: SafeCanvasAgentState,
    now = Date.now(),
): ProductionRunCheckpoint {
    const nodeIdsOnCanvas = new Set(state.nodes.map((node) => node.id));
    const receipts = checkpoint.receipts.map((receipt) => {
        if (receipt.status !== 'succeeded') return receipt;
        return receiptStillValidOnCanvas(receipt, state)
            ? receipt
            : {
                ...receipt,
                status: 'failed' as const,
                error: 'canvas_state_missing',
                finishedAt: receipt.finishedAt ?? now,
            };
    });
    const createdNodeIds = checkpoint.nodeIdContext.createdNodeIds.filter((id) => nodeIdsOnCanvas.has(id));
    const createdGenNodeIds = checkpoint.nodeIdContext.createdGenNodeIds.filter((id) => nodeIdsOnCanvas.has(id));
    const createdInputImageNodeIds = checkpoint.nodeIdContext.createdInputImageNodeIds.filter(
        (id) => nodeIdsOnCanvas.has(id),
    );
    const inputImageNodeIdByIndex: Record<number, string> = {};
    for (const [key, value] of Object.entries(checkpoint.nodeIdContext.inputImageNodeIdByIndex)) {
        if (nodeIdsOnCanvas.has(value)) inputImageNodeIdByIndex[Number(key)] = value;
    }
    let run = checkpoint.run.projectId && state.projectId && checkpoint.run.projectId !== state.projectId
        ? checkpoint.run
        : checkpoint.run;
    const resumesDeliveryOnly = run.status === 'reviewing'
        && run.delivery?.config.autoSave
        && run.delivery.status === 'pending';
    if (
        ACTIVE_RUN_STATUSES.has(run.status)
        && run.status !== 'paused'
        && run.status !== 'waiting_approval'
        && !resumesDeliveryOnly
    ) {
        run = updateProductionRunStatus(run, 'paused', '应用重启后已按画布真实状态暂停，可从准确步骤继续', now);
    }
    const pendingFromFailedCreates = receipts
        .filter((receipt) => receipt.status === 'failed' && receipt.error === 'canvas_state_missing')
        .map((receipt) => ({
            toolCallId: receipt.requestId,
            tool: receipt.tool,
            action: receipt.action,
            summary: `${receipt.action} 在画布上已丢失，需要补做`,
            abortReason: 'interrupted' as const,
        }));
    const pendingToolCalls = [
        ...checkpoint.pendingToolCalls,
        ...pendingFromFailedCreates.filter(
            (item) => !checkpoint.pendingToolCalls.some((pending) => pending.toolCallId === item.toolCallId),
        ),
    ].slice(0, MAX_PENDING);
    return {
        ...checkpoint,
        savedAt: now,
        canvasStateVersion: finiteInt(state.stateVersion, checkpoint.canvasStateVersion),
        run: {
            ...run,
            currentStateVersion: finiteInt(state.stateVersion, run.currentStateVersion),
        },
        receipts,
        pendingToolCalls,
        nodeIdContext: {
            ...checkpoint.nodeIdContext,
            createdNodeIds,
            createdGenNodeIds,
            createdInputImageNodeIds,
            inputImageNodeIdByIndex,
            lastNodeId: checkpoint.nodeIdContext.lastNodeId && nodeIdsOnCanvas.has(checkpoint.nodeIdContext.lastNodeId)
                ? checkpoint.nodeIdContext.lastNodeId
                : createdNodeIds[createdNodeIds.length - 1],
            lastGenNodeId: checkpoint.nodeIdContext.lastGenNodeId && nodeIdsOnCanvas.has(checkpoint.nodeIdContext.lastGenNodeId)
                ? checkpoint.nodeIdContext.lastGenNodeId
                : createdGenNodeIds[createdGenNodeIds.length - 1],
            lastInputNodeId: checkpoint.nodeIdContext.lastInputNodeId && nodeIdsOnCanvas.has(checkpoint.nodeIdContext.lastInputNodeId)
                ? checkpoint.nodeIdContext.lastInputNodeId
                : createdInputImageNodeIds[createdInputImageNodeIds.length - 1],
        },
    };
}

function describeReceipt(receipt: ProductionActionReceipt): string {
    const node = receipt.result?.nodeId || receipt.nodeIds?.[0];
    const nodeBit = node ? ` → ${node}` : '';
    if (receipt.status === 'succeeded') return `${receipt.action}${nodeBit}`;
    if (receipt.status === 'aborted_before_dispatch') {
        return `${receipt.action}${nodeBit}（${ABORTED_BEFORE_DISPATCH}）`;
    }
    if (receipt.status === 'failed') return `${receipt.action}${nodeBit}（失败）`;
    return `${receipt.action}${nodeBit}（已开始未确认）`;
}

export function buildPreciseResumeBrief(
    checkpoint: ProductionRunCheckpoint,
    state: SafeCanvasAgentState,
): string {
    const reconciled = reconcileProductionCheckpointWithCanvas(checkpoint, state);
    const succeeded = reconciled.receipts.filter((item) => item.status === 'succeeded');
    const pending = [
        ...reconciled.receipts.filter((item) =>
            item.status === 'aborted_before_dispatch' || item.status === 'failed' || item.status === 'started',
        ),
        ...reconciled.pendingToolCalls,
    ];
    const completedTasks = reconciled.run.tasks.filter((task) => task.status === 'completed');
    const openTasks = reconciled.run.tasks.filter((task) => task.status !== 'completed');
    const nextStep = pending[0];
    const nextLabel = nextStep && 'action' in nextStep
        ? `${nextStep.tool}${nextStep.action ? ` · ${nextStep.action}` : ''}`
        : nextStep
            ? `${(nextStep as ProductionPendingToolCall).tool}${(nextStep as ProductionPendingToolCall).action ? ` · ${(nextStep as ProductionPendingToolCall).action}` : ''}`
            : openTasks[0]?.title || '尚未完成的生产步骤';
    return [
        '【精确续跑，不要重新猜画布】',
        `runId=${reconciled.runId}；projectId=${reconciled.projectId || 'none'}；画布版本 ${finiteInt(state.stateVersion, reconciled.canvasStateVersion)}。`,
        `已成功步骤（禁止重复执行）：${succeeded.length ? succeeded.map(describeReceipt).slice(0, 12).join('；') : '无'}。`,
        `未执行 / 中断步骤：${
            pending.length
                ? pending.slice(0, 8).map((item) => {
                    if ('status' in item) return describeReceipt(item);
                    const pendingCall = item as ProductionPendingToolCall;
                    return `${pendingCall.action || pendingCall.tool}${pendingCall.abortReason ? `（${pendingCall.abortReason}）` : ''}`;
                }).join('；')
                : '无'
        }。`,
        `已完成任务：${completedTasks.length ? completedTasks.map((task) => task.title).join('、') : '无'}。`,
        `待完成任务：${openTasks.length ? openTasks.map((task) => task.title).join('、') : '无'}。`,
        `已创建节点：${reconciled.nodeIdContext.createdNodeIds.join(', ') || '无'}。`,
        `已提交生成：${
            [...new Set(succeeded.flatMap((item) => item.submittedNodeIds ?? []))].join(', ') || '无'
        }。`,
        `下一步必须从「${nextLabel}」精确继续，禁止重复已成功的创建、连接和生成。`,
    ].join('\n');
}

export function lookupSucceededReceiptResult(
    requestId?: string | null,
    state?: SafeCanvasAgentState | null,
    actionKey?: string | null,
): ProductionCompactExecuteResult | null {
    const requestReceipt = getProductionActionReceipt(requestId);
    const keyedReceipt = getProductionActionReceiptByKey(actionKey);
    const projectReceipt = state ? loadProductionRunCheckpoint(state.projectId)?.receipts.find((item) => item.requestId === requestId) : null;
    const receipt = [requestReceipt, projectReceipt, keyedReceipt].find((candidate) => candidate?.status === 'succeeded' && candidate.result &&
        (!state || ((candidate.projectId ?? null) === (state.projectId ?? null) && receiptStillValidOnCanvas(candidate, state))) &&
        (!actionKey || !candidate.actionKey || candidate.actionKey === actionKey));
    if (!receipt?.result) return null;
    return { ...receipt.result, reused: true };
}

export function shouldSkipDuplicateMutatingAction(input: {
    action: string;
    payload?: Record<string, unknown>;
    state: SafeCanvasAgentState;
    checkpoint?: ProductionRunCheckpoint | null;
}): { skip: boolean; reason?: string; nodeId?: string } {
    const action = text(input.action, 80);
    if (!MUTATING_ACTIONS.has(action)) return { skip: false };
    const payload = input.payload && typeof input.payload === 'object' ? input.payload : {};
    if (action === 'connect_nodes') {
        const from = text(payload.from || payload.fromNodeId, 128);
        const to = text(payload.to || payload.toNodeId, 128);
        if (canvasHasConnection(input.state, from, to)) {
            return { skip: true, reason: 'connection_exists', nodeId: to };
        }
    }
    if (action === 'connect_multi_refs') {
        const to = text(payload.to || payload.toNodeId, 128);
        const fromRaw = payload.fromNodes ?? payload.refs ?? payload.from;
        const fromNodes = Array.isArray(fromRaw)
            ? fromRaw.map((item) => text(item, 128)).filter(Boolean)
            : [text(fromRaw, 128)].filter(Boolean);
        if (to && fromNodes.length > 0 && fromNodes.every((from) => canvasHasConnection(input.state, from, to))) {
            return { skip: true, reason: 'connections_exist', nodeId: to };
        }
    }
    if (action === 'run_generation' || action === 'execute_node') {
        const nodeId = text(payload.nodeId || payload.id, 128);
        if (canvasGenerationAlreadyCommitted(input.state, nodeId)) {
            return { skip: true, reason: 'generation_already_committed', nodeId };
        }
    }
    if (action === 'create_node' || action === 'create_gen_image') {
        const requestedId = text(payload.id || payload.nodeId, 128);
        if (requestedId && canvasHasNode(input.state, requestedId)) {
            return { skip: true, reason: 'node_exists', nodeId: requestedId };
        }
        const imageIndex = Number(payload.imageIndex);
        const mapped = Number.isInteger(imageIndex) && imageIndex > 0
            ? input.checkpoint?.nodeIdContext.inputImageNodeIdByIndex[imageIndex]
            : undefined;
        if (mapped && canvasHasNode(input.state, mapped)) {
            return { skip: true, reason: 'reference_index_exists', nodeId: mapped };
        }
    }
    return { skip: false };
}

export function isResumableProductionRun(run?: ProductionRun | null): boolean {
    if (!run) return false;
    return ACTIVE_RUN_STATUSES.has(run.status);
}
