import { useSyncExternalStore } from 'react';
import type { SafeCanvasAgentState } from '../utils/canvasAgentBridgeState';

type Listener = () => void;
type UnknownRecord = Record<string, unknown>;

export type ProductionDiffOperationKind = 'create' | 'update' | 'delete' | 'connect' | 'run';

export type ProductionDiffOperation = {
    id: string;
    kind: ProductionDiffOperationKind;
    label: string;
    nodeId?: string;
    nodeType?: string;
    fromNodeId?: string;
    toNodeId?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
};

export type ProductionDiffPreview = {
    id: string;
    runId: string;
    title: string;
    summary: string;
    operations: ProductionDiffOperation[];
    createdAt: number;
};

const listeners = new Set<Listener>();
let activePreview: ProductionDiffPreview | null = null;
let pendingResolution: { id: string; resolve: (approved: boolean) => void } | null = null;

function emit(): void {
    for (const listener of listeners) listener();
}

function record(value: unknown): UnknownRecord {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as UnknownRecord
        : {};
}

function actionPayload(row: UnknownRecord): UnknownRecord {
    return { ...row, ...record(row.payload) };
}

function numberValue(value: unknown): number | undefined {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function nodeLabel(state: SafeCanvasAgentState, nodeId: string): string {
    const node = state.nodes.find((item) => item.id === nodeId);
    return String(node?.nodeName || node?.type || nodeId || '节点');
}

function operationFromAction(
    action: string,
    payload: UnknownRecord,
    state: SafeCanvasAgentState,
    index: number,
): ProductionDiffOperation[] {
    const nodeId = String(payload.nodeId || payload.id || '').trim();
    const nodeType = String(payload.type || payload.nodeType || '').trim();
    const base = { id: `diff-op-${index + 1}` };

    if (action === 'gen_image') {
        const references = Array.isArray(payload.references) ? payload.references
            : Array.isArray(payload.referenceNodeIds) ? payload.referenceNodeIds.map((nodeId) => ({ nodeId })) : [];
          return [
              { ...base, kind: 'create', nodeType: 'gen-image', label: `新增 ${String(payload.nodeName || '生成图片')}` },
              ...(record(payload.revisionOf).nodeId ? [{ id: `${base.id}-revision`, kind: 'connect' as const,
                  fromNodeId: String(record(payload.revisionOf).nodeId), label: `修改 ${nodeLabel(state, String(record(payload.revisionOf).nodeId))} 的当前成品，保留原图` }] : []),
            ...references.map((ref, i): ProductionDiffOperation => {
                const item = record(ref);
                return { id: `${base.id}-ref-${i}`, kind: 'connect', fromNodeId: String(item.nodeId || '') || undefined,
                    label: `参考 ${String(item.refId || nodeLabel(state, String(item.nodeId || '')))} · ${String(item.use || 'primary')}` };
            }),
            { id: `${base.id}-run`, kind: 'run', label: '提交图片生成' },
        ];
    }

    if (action === 'create_node' || action === 'create_gen_image') {
        const type = nodeType || (action === 'create_gen_image' ? 'gen-image' : 'text-node');
        return [{
            ...base,
            kind: 'create',
            label: `新增 ${String(payload.nodeName || type)}`,
            nodeType: type,
            x: numberValue(payload.x),
            y: numberValue(payload.y),
            width: numberValue(payload.width),
            height: numberValue(payload.height),
        }];
    }
    if (action === 'create_image_series') {
        const items = (Array.isArray(payload.prompts)
            ? payload.prompts
            : Array.isArray(payload.items)
              ? payload.items
              : Array.isArray(payload.variants)
                ? payload.variants
                : []).slice(0, 24);
        return items.map((item, itemIndex) => {
            const row = record(item);
            return {
                id: `${base.id}-${itemIndex + 1}`,
                kind: 'create' as const,
                label: `新增 ${String(row.nodeName || `生成图 ${itemIndex + 1}`)}`,
                nodeType: 'gen-image',
            };
        });
    }
    if (action === 'update_node') {
        return [{ ...base, kind: 'update', nodeId, label: `修改 ${nodeLabel(state, nodeId)}` }];
    }
    if (action === 'delete_node' || action === 'cleanup_orphan_nodes') {
        return [{
            ...base,
            kind: 'delete',
            nodeId: nodeId || undefined,
            label: action === 'cleanup_orphan_nodes' ? '清理孤立节点' : `删除 ${nodeLabel(state, nodeId)}`,
        }];
    }
    if (action === 'connect_nodes' || action === 'connect_multi_refs') {
        const fromNodeId = String(payload.from || payload.fromNodeId || '').trim();
        const toNodeId = String(payload.to || payload.toNodeId || '').trim();
        return [{
            ...base,
            kind: 'connect',
            fromNodeId: fromNodeId || undefined,
            toNodeId: toNodeId || undefined,
            label: action === 'connect_multi_refs' ? '连接多张参考图' : '建立节点连接',
        }];
    }
    if (action === 'run_generation' || action === 'execute_node') {
        return [{ ...base, kind: 'run', nodeId, label: `运行 ${nodeLabel(state, nodeId)}` }];
    }
    return [];
}

export function buildProductionDiffPreview(input: {
    runId: string;
    action: string;
    payload: UnknownRecord;
    state: SafeCanvasAgentState;
    now?: number;
}): ProductionDiffPreview | null {
    const actionRows = input.action === 'batch_actions' && Array.isArray(input.payload.actions)
        ? input.payload.actions
            .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
            .map((row) => ({ action: String(row.action || '').trim(), payload: actionPayload(row) }))
        : [{ action: input.action, payload: input.payload }];
    const operations = actionRows.flatMap((row, index) =>
        operationFromAction(row.action, row.payload, input.state, index));
    if (operations.length === 0) return null;

    const count = (kind: ProductionDiffOperationKind) => operations.filter((item) => item.kind === kind).length;
    const parts = [
        count('create') ? `新增 ${count('create')}` : '',
        count('update') ? `修改 ${count('update')}` : '',
        count('delete') ? `删除 ${count('delete')}` : '',
        count('connect') ? `连接 ${count('connect')}` : '',
        count('run') ? `运行 ${count('run')}` : '',
    ].filter(Boolean);
    const now = input.now ?? Date.now();
    return {
        id: `production-diff-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        runId: input.runId,
        title: '执行前改动预览',
        summary: parts.join(' · '),
        operations,
        createdAt: now,
    };
}

export function getProductionDiffPreview(): ProductionDiffPreview | null {
    return activePreview;
}

export function subscribeProductionDiffPreview(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useProductionDiffPreview(): ProductionDiffPreview | null {
    return useSyncExternalStore(
        subscribeProductionDiffPreview,
        getProductionDiffPreview,
        getProductionDiffPreview,
    );
}

export function requestProductionDiffPreview(
    preview: ProductionDiffPreview,
    signal?: AbortSignal,
): Promise<boolean> {
    if (pendingResolution) pendingResolution.resolve(false);
    activePreview = preview;
    emit();

    return new Promise<boolean>((resolve, reject) => {
        const finish = (approved: boolean) => {
            signal?.removeEventListener('abort', abort);
            if (pendingResolution?.id === preview.id) pendingResolution = null;
            if (activePreview?.id === preview.id) activePreview = null;
            emit();
            resolve(approved);
        };
        const abort = () => {
            if (pendingResolution?.id === preview.id) pendingResolution = null;
            if (activePreview?.id === preview.id) activePreview = null;
            emit();
            reject(new DOMException('Aborted', 'AbortError'));
        };
        pendingResolution = { id: preview.id, resolve: finish };
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
    });
}

export function resolveProductionDiffPreview(previewId: string, approved: boolean): void {
    if (pendingResolution?.id !== previewId) return;
    pendingResolution.resolve(approved);
}
