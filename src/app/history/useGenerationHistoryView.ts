import { useEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { resolveGenerationPreviewTargetIds } from '../../utils/generationPreviewTargets';
import { resolveHistoryRuntimeNodeId } from '../../utils/historyTaskLifecycle';

const COMPLETED_PREVIEW_BACKFILL_WINDOW_MS = 30 * 60_000;

export function indexGenerationHistoryByNodeId(history: HistoryItem[]): Map<string, HistoryItem[]> {
    const grouped = new Map<string, HistoryItem[]>();
    for (const item of history) {
        const nodeId = resolveHistoryRuntimeNodeId(item);
        if (!nodeId) continue;
        const items = grouped.get(nodeId);
        if (items) items.push(item);
        else grouped.set(nodeId, [item]);
    }
    return grouped;
}

export function applyCompletedPreviewBackfill(
    nodes: CanvasNode[],
    connections: Connection[],
    history: HistoryItem[],
    completedKeys: Set<string>,
    now = Date.now(),
): CanvasNode[] {
    const latestBySourceNodeId = new Map<string, HistoryItem>();
    for (const item of history) {
        if (item.status !== 'completed' || item.type !== 'image' || !item.sourceNodeId) continue;
        const startedAt = Number(item.startTime || 0);
        if (!Number.isFinite(startedAt) || startedAt <= 0 || now - startedAt > COMPLETED_PREVIEW_BACKFILL_WINDOW_MS) continue;
        const resultUrl = String(
            item.url || item.mjImages?.find(Boolean) || item._ossRemoteUrl || item.thumbnailUrl || '',
        ).trim();
        const sourceNodeId = String(item.sourceNodeId);
        if (!resultUrl || latestBySourceNodeId.has(sourceNodeId)) continue;
        latestBySourceNodeId.set(sourceNodeId, item);
    }
    if (latestBySourceNodeId.size === 0) return nodes;

    const nodesById = new Map(nodes.map((node, index) => [String(node.id), { node, index }]));
    let next: CanvasNode[] | undefined;
    for (const [sourceNodeId, item] of latestBySourceNodeId) {
        const sourceEntry = nodesById.get(sourceNodeId);
        if (!sourceEntry || sourceEntry.node.isGenerating || sourceEntry.node.settings?.isGenerating === true) continue;
        const resultUrl = String(
            item.url || item.mjImages?.find(Boolean) || item._ossRemoteUrl || item.thumbnailUrl || '',
        ).trim();
        const targetIds = resolveGenerationPreviewTargetIds({
            sourceNode: sourceEntry.node,
            connections,
            nodes,
        });
        for (const targetId of targetIds) {
            const targetEntry = nodesById.get(String(targetId));
            if (!targetEntry || targetEntry.node.type !== 'preview' || String(targetEntry.node.content || '').trim()) continue;
            const backfillKey = `${item.id}:${targetId}`;
            if (completedKeys.has(backfillKey)) continue;
            completedKeys.add(backfillKey);
            if (!next) next = nodes.slice();
            next[targetEntry.index] = {
                ...targetEntry.node,
                content: resultUrl,
                previewType: 'image',
                previewMjImages: item.mjImages?.length ? item.mjImages : undefined,
                selectedPreviewImage: item.mjImages?.find(Boolean) || resultUrl,
            };
        }
    }
    return next ?? nodes;
}

interface UseGenerationHistoryViewOptions {
    history: HistoryItem[];
    connections: Connection[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
}

export function useGenerationHistoryView({
    history,
    connections,
    setNodes,
}: UseGenerationHistoryViewOptions): Map<string, HistoryItem[]> {
    const generationHistoryByNodeId = useMemo(
        () => indexGenerationHistoryByNodeId(history),
        [history],
    );
    const completedKeysRef = useRef(new Set<string>());

    useEffect(() => {
        const now = Date.now();
        setNodes((nodes) => applyCompletedPreviewBackfill(
            nodes,
            connections,
            history,
            completedKeysRef.current,
            now,
        ));
    }, [connections, history, setNodes]);

    return generationHistoryByNodeId;
}
