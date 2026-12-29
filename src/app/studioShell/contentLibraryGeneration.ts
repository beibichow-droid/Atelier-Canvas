import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { studioGenerationMeta, type StudioGenerationDraft } from './studioGeneration';
import type { GenerationContent } from './contentLibraryTypes';

export function captureGenerationContent(workspaceId: string, sessionId: string, nodes: CanvasNode[], connections: Connection[], history: HistoryItem[], draft: StudioGenerationDraft): GenerationContent {
    const ids = new Set(nodes.filter(node => studioGenerationMeta(node)?.sessionId === sessionId).map(node => node.id));
    draft.references.forEach(ref => ids.add(ref.nodeId));
    // Follow upstream dependencies only. Other sessions using the same reference stay outside.
    let changed = true;
    while (changed) {
        const size = ids.size;
        for (const node of nodes) if (ids.has(node.id)) studioGenerationMeta(node)?.references.forEach(ref => ids.add(ref.nodeId));
        for (const edge of connections) if (ids.has(edge.to)) { ids.add(edge.from); edge.fromGroupNodeIds?.forEach(id => ids.add(id)); }
        changed = ids.size !== size;
    }
    const selected = nodes.filter(node => ids.has(node.id)).map(node => {
        const meta = studioGenerationMeta(node);
        if (!meta || meta.sessionId === sessionId) return node;
        const settings = { ...node.settings }; delete settings.studioGeneration;
        return { ...node, settings };
    });
    if (selected.length !== ids.size) throw new Error('部分参考素材已不存在，请先移除失效引用');
    return JSON.parse(JSON.stringify({ kind: 'generation', workspaceId, sessionId, draft,
        nodes: selected, connections: connections.filter(edge => ids.has(edge.from) && ids.has(edge.to)),
        history: history.filter(item => ids.has(item.sourceNodeId || '') || item.studioImageTool?.sessionId === sessionId) }));
}

export function stoppedLibraryHistory(items: HistoryItem[]): HistoryItem[] {
    return items.map(item => ({ ...item, apiConfig: undefined, remoteTaskId: undefined, studioImageTool: undefined,
        status: item.status === 'generating' ? 'failed' : item.status,
        errorMsg: item.status === 'generating' ? '保存时任务尚未完成，恢复后不会自动提交。' : item.errorMsg }));
}
export function cloneGenerationContent(content: GenerationContent, workspaceId: string): GenerationContent {
    const ids = new Map<string, string>();
    const mapped = (id: string) => { if (!ids.has(id)) ids.set(id, crypto.randomUUID()); return ids.get(id)!; };
    const sessionId = mapped(content.sessionId);
    content.nodes.forEach(node => { mapped(node.id); const meta = studioGenerationMeta(node); if (meta) mapped(meta.roundId); });
    content.history.forEach(item => mapped(item.id));
    const collectIds = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) { value.forEach(collectIds); return; }
        const record = value as Record<string, unknown>;
        if (typeof record.id === 'string') mapped(record.id);
        Object.values(record).forEach(collectIds);
    };
    collectIds(content.nodes); collectIds(content.connections); collectIds(content.history);
    const remap = (value: unknown, key = ''): unknown => {
        if (typeof value === 'string' && /^(id|nodeId|sourceNodeId|targetPreviewId|selectedPreviewId|_autoCreatedPreviewId|from|to|sessionId|roundId|historyId|studioImageToolHistoryId)$/.test(key)) return ids.get(value) || value;
        if (Array.isArray(value)) return value.map(item => typeof item === 'string' && /^(historyIds|fromGroupNodeIds|studioGenerationFavoriteIds)$/.test(key) ? ids.get(item) || item : remap(item));
        if (!value || typeof value !== 'object') return value;
        return Object.fromEntries(Object.entries(value).filter(([field]) => !/^(remoteTaskId|taskId|requestKey|apiConfig|codexThreadId|studioImageTool.*|_ossUploading|_localFilePath|localFilePath)$/.test(field)).map(([field, item]) => [field, remap(item, field)]));
    };
    const result = remap(content) as GenerationContent;
    result.workspaceId = workspaceId; result.sessionId = sessionId;
    result.connections = result.connections.map(edge => ({ ...edge, id: crypto.randomUUID() }));
    result.nodes = result.nodes.map(node => ({ ...node, isGenerating: false, extractingFrames: false,
        errorMsg: node.isGenerating || node.settings?.isGenerating ? '保存时任务尚未完成，恢复后不会自动提交。' : node.errorMsg,
        settings: { ...node.settings, isGenerating: false, progress: undefined, studioGenerationSettled: true } }));
    result.history = stoppedLibraryHistory(result.history);
    return result;
}
