import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { commitCanvasNodes } from '../nodeCommands/useCanvasDocumentState';

type Ports = {
    document: GenerationDocumentSession;
    readNodes: () => CanvasNode[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    readText: () => Promise<string>;
    applied: (nodeId: string) => void;
    error: (message: string) => void;
};

/** 剪贴板读取与节点提交的业务入口，键盘过滤仍由界面适配器负责。 */
export function createClipboardPromptInput(read: () => Ports) {
    let active = true;
    const pending = new Map<string, { source: CanvasNode; valid: boolean; documentCurrent: () => boolean }>();
    const matches = (source: CanvasNode, node: CanvasNode | undefined) =>
        !!node && node.type === source.type && node.prompt === source.prompt;
    return {
        activate() { active = true; },
        observe(nodes: CanvasNode[]) {
            for (const [id, request] of pending) {
                if (!request.documentCurrent() || !matches(request.source, nodes.find(node => node.id === request.source.id))) {
                    request.valid = false; pending.delete(id);
                }
            }
        },
        dispose() { active = false; for (const request of pending.values()) request.valid = false; pending.clear(); },
        async replace(source: CanvasNode) {
            const ports = read(), lease = ports.document.lease(), request = { source, valid: true, documentCurrent: lease.isCurrent };
            pending.set(source.id, request);
            const current = () => active && request.valid && pending.get(source.id) === request && lease.isCurrent();
            let awaitingCommit = false;
            try {
                if (!current()) return;
                const text = await ports.readText();
                if (!current() || !matches(source, ports.readNodes().find(node => node.id === source.id))) return;
                if (!text.trim()) { ports.error('剪贴板为空'); return; }
                const reduce = (nodes: CanvasNode[]) => {
                    const index = nodes.findIndex(node => node.id === source.id);
                    if (!current() || !matches(source, nodes[index])) return { nodes, result: false };
                    const next = nodes.slice(); next[index] = { ...nodes[index], prompt: text };
                    return { nodes: next, result: true };
                };
                // 传递原 writer，只有真实提交回执才能显示成功；独立普通 setter 仍可提交但不假报确认。
                awaitingCommit = true;
                if (!commitCanvasNodes(ports.setNodes, reduce, applied => {
                    if (applied && current()) ports.applied(source.id);
                    if (pending.get(source.id) === request) pending.delete(source.id);
                })) {
                    ports.setNodes(nodes => reduce(nodes).nodes);
                    // 独立同步 setter 没有回执；已发布快照可清理，延迟 setter 留到 observe 确认。
                    if (!matches(source, ports.readNodes().find(node => node.id === source.id))) awaitingCommit = false;
                }
            } catch (error) {
                if (current()) ports.error((error as Error)?.message || '无法读取剪贴板');
                awaitingCommit = false;
            } finally {
                if (!awaitingCommit && pending.get(source.id) === request) pending.delete(source.id);
            }
        },
    };
}
