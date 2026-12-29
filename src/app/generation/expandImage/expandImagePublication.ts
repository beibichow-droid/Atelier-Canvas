import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import type { GenerationDocumentSession } from '../generationDocumentSession';
import { claimEditImageTask } from '../editImage/editImageTaskOwnership';
import { capInFlightGenerationProgress } from '../../../utils/historyTaskLifecycle';
import {
    applyExpandRemoteResultPreview, buildExpandCompletionHistoryItem, buildExpandResultInputImagePatch,
    clearAuxResultPendingFields, createExpandResultInputImageNode, prepareExpandPreviewDisplayUrls,
} from '../../../utils/expandResultPreview';
import { createHistoryTimeFields } from '../../../utils/historySort';
import type { ExpandSubmissionContext, ExpandTaskCallbacks } from './expandImageSubmission';

export type ExpandImageTask = ExpandTaskCallbacks & {
    previewNodeId: string;
    historyId: string;
    startTime: number;
    isCurrent: () => boolean;
};
type Options = ExpandSubmissionContext & {
    documentSession?: GenerationDocumentSession;
    sourceNode?: CanvasNode;
    existingNodes: CanvasNode[];
    modelId?: string;
    modelName?: string;
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    onSettled?: (task: ExpandImageTask, error?: Error) => void;
};
type PendingNode = CanvasNode & { _expandPending?: boolean; _expandTaskStartTime?: number };

/** 仅管理扩图尝试身份与结果发布，节点、连线和历史仍使用现有 React 文档。 */
export function startExpandImageTask(options: Options, io = { prepare: prepareExpandPreviewDisplayUrls, now: Date.now }): ExpandImageTask | null {
    const lease = options.documentLease ?? options.documentSession?.lease();
    const valid = () => !lease || lease.isCurrent();
    if (!valid()) return null;
    const ownership = claimEditImageTask(options.documentSession, `expand:${options.sourceNode?.id || 'context-menu'}`);
    if (!ownership) return null;
    const current = () => valid() && ownership.valid();
    const setNodes = (update: (nodes: CanvasNode[]) => CanvasNode[]) => {
        if (current()) options.setNodes(previous => current() ? update(previous) : previous);
    };
    const setHistory = (update: (history: HistoryItem[]) => HistoryItem[]) => {
        // 历史记录属于已派发任务；切项目只阻止画布/UI 写入，终态仍按固定身份更新历史。
        options.setHistory?.(update);
    };
    try {
        // 所有 ID 和节点工厂调用均在 functional updater 外，允许 React 重放更新。
        const previewNodeId = options.generateId(), historyId = options.generateId(), startTime = io.now();
        const edge = options.sourceNode && options.setConnections
            ? { id: options.generateId(), from: options.sourceNode.id, to: previewNodeId } : null;
        const resultNode = createExpandResultInputImageNode({ id: previewNodeId, sourceNode: options.sourceNode,
            existingNodes: options.existingNodes, modelId: options.modelId, modelName: options.modelName,
            pending: true, nodeName: '智能扩图', startTime });
        const base: HistoryItem = { id: historyId, type: 'image', url: '', prompt: '智能扩图',
            ...createHistoryTimeFields(startTime), status: 'generating', progress: 0,
            modelName: options.modelName || '智能扩图', sourceNodeId: options.sourceNode?.id,
            targetPreviewId: previewNodeId };
        const settings = { expandModelId: options.modelId, expandModelName: options.modelName, model: options.modelName };
        const ownsHistory = (item: HistoryItem) => item.id === historyId && item.startTime === startTime && item.targetPreviewId === previewNodeId;
        const ownsNode = (node: PendingNode) => node.id === previewNodeId &&
            (node._expandTaskStartTime ?? node.settings?._expandTaskStartTime) === startTime;
        const pendingNode = (node: PendingNode) => ownsNode(node) &&
            (node._expandPending === true || node.settings?._expandPending === true) && !node.content;
        let terminal = false, remoteTaskId: string | undefined;
        const settle = (error?: Error) => {
            ownership.release();
            if (current()) options.onSettled?.(task, error);
        };
        const task: ExpandImageTask = {
            previewNodeId, historyId, startTime, isCurrent: current,
            onRemoteTaskId(id) {
                if (terminal) return;
                remoteTaskId = id;
                setHistory(previous => previous.map(item => ownsHistory(item) && item.status === 'generating' ? { ...item, remoteTaskId: id } : item));
            },
            onProgress(value) {
                if (terminal) return;
                setHistory(previous => previous.map(item => ownsHistory(item) && item.status === 'generating'
                    ? { ...item, progress: capInFlightGenerationProgress(value) } : item));
            },
            onError(error) {
                if (terminal) return;
                terminal = true;
                try {
                    setNodes(previous => previous.map(node => pendingNode(node) ? { ...clearAuxResultPendingFields(node), errorMsg: error.message } : node));
                    setHistory(previous => previous.map(item => ownsHistory(item) && item.status === 'generating'
                        ? { ...item, status: 'failed', progress: 0, errorMsg: error.message } : item));
                } finally {
                    settle(error);
                }
            },
            async onSuccess(urls) {
                if (terminal) return;
                const remoteUrl = String(urls[0] || '').trim();
                if (!remoteUrl) { task.onError?.(new Error('扩图未返回结果')); return; }
                terminal = true;
                const canEnhance = (node: PendingNode) => ownsNode(node) && node.content === remoteUrl &&
                    !node._expandPending && !node.settings?._expandPending;
                const durationMs = Math.max(0, io.now() - startTime);
                const completed = { ...base, url: remoteUrl, originalUrl: remoteUrl, status: 'completed', progress: 100,
                    durationMs, generationTime: `${(durationMs / 1000).toFixed(1)}s`, remoteTaskId } as HistoryItem;
                const finishHistory = (item: HistoryItem) => {
                    setHistory(previous => previous.map(row => ownsHistory(row) && row.status === 'generating'
                        ? { ...row, ...item } : row));
                };
                try {
                    // 画布立刻上屏；历史保持 generating，等本地/OSS 字段齐了再终态，避免关面板冷压缩和外链被 OSS 列表滤掉。
                    setNodes(previous => previous.map(node => {
                        if (!pendingNode(node)) return node;
                        const immediate = applyExpandRemoteResultPreview(node, remoteUrl, settings);
                        return { ...immediate, _expandTaskStartTime: startTime,
                            settings: { ...immediate.settings, _expandTaskStartTime: startTime } } as CanvasNode;
                    }));
                    const prepared = await io.prepare(previewNodeId, urls);
                    finishHistory(prepared.primaryDisplayUrl
                        ? buildExpandCompletionHistoryItem(prepared, completed)
                        : completed);
                    if (!prepared.primaryDisplayUrl) return;
                    setNodes(previous => previous.map(node => canEnhance(node)
                        ? { ...node, ...buildExpandResultInputImagePatch(prepared, settings, node.settings) } : node));
                } catch (error) {
                    // 缓存或缩略图增强失败不能把已付费取得的远程结果改成失败。
                    console.warn('[智能扩图] 素材增强失败，已保留远程结果', error);
                    finishHistory(completed);
                } finally {
                    try {
                        setNodes(previous => previous.map(node => canEnhance(node) ? clearAuxResultPendingFields(node) : node));
                    } finally {
                        settle();
                    }
                }
            },
        };
        setNodes(previous => previous.some(node => node.id === previewNodeId) ? previous : [...previous, resultNode]);
        if (edge && current()) options.setConnections?.(previous => current() && !previous.some(item => item.id === edge.id) ? [...previous, edge] : previous);
        setHistory(previous => previous.some(item => item.id === historyId) ? previous : [base, ...previous]);
        return task;
    } catch (error) {
        ownership.release();
        throw error;
    }
}
