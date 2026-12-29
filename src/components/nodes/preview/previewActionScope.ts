import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../../types';
import type { GenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import { applyNodePatches } from '../../../app/nodeCommands/nodePatchPlan';
import { commitCanvasNodes } from '../../../app/nodeCommands/useCanvasDocumentState';

type Ports = { node: CanvasNode; nodes: CanvasNode[]; document?: GenerationDocumentSession;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>> };
const identity = (node: CanvasNode) => JSON.stringify([node.type, node.content, node._contentAssetId,
    node.previewMjImages, node.settings?._stitchedFullUrl, node.settings?._contentAssetId]);

/** 只保存异步操作归属；节点数据仍读取现有文档，未新增可写节点 store。 */
export function createPreviewActionScope(read: () => Ports) {
    let active = true, lifetime = {};
    const pending = new Set<{ id: string; identity: string; alive: boolean; channel?: string; documentCurrent: () => boolean; observe?: (nodes: CanvasNode[]) => void }>();
    const channels = new Map<string, object>();
    return {
        activate() { active = true; },
        dispose() { active = false; lifetime = {}; pending.clear(); channels.clear(); },
        observe(nodes: CanvasNode[]) {
            for (const request of pending) {
                if (!request.documentCurrent()) { request.alive = false; pending.delete(request); continue; }
                const node = nodes.find(item => item.id === request.id);
                if (!node || identity(node) !== request.identity) { request.alive = false; pending.delete(request); }
                else request.observe?.(nodes);
            }
        },
        begin(channel?: string) {
            const ports = read(), lease = ports.document?.lease(), own = lifetime, channelToken = {};
            if (channel) for (const previous of pending) {
                if (previous.channel === channel) { previous.alive = false; pending.delete(previous); }
            }
            const request: { id: string; identity: string; alive: boolean; channel?: string; documentCurrent: () => boolean; observe?: (nodes: CanvasNode[]) => void } =
                { id: ports.node.id, identity: identity(ports.node), alive: true, channel, documentCurrent: () => !lease || lease.isCurrent() };
            pending.add(request);
            if (channel) channels.set(channel, channelToken);
            const valid = (nodes = read().nodes) => active && own === lifetime && request.alive &&
                request.documentCurrent() && (!channel || channels.get(channel) === channelToken) &&
                nodes.some(node => node.id === request.id && identity(node) === request.identity);
            let pendingCommits = 0, finished = false;
            let fallbackChecks: Array<{ accepted: (nodes: CanvasNode[]) => boolean; complete: () => void }> = [];
            request.observe = nodes => {
                fallbackChecks = fallbackChecks.filter(check => {
                    if (!check.accepted(nodes)) return true;
                    check.complete(); return false;
                });
                if (finished && !pendingCommits) pending.delete(request);
            };
            const commit = (apply: (nodes: CanvasNode[]) => CanvasNode[], accepted: (nodes: CanvasNode[]) => boolean, applied?: () => void) => {
                if (!valid() || accepted(read().nodes)) return;
                pendingCommits++;
                const reduce = (nodes: CanvasNode[]) => ({ nodes: valid(nodes) ? apply(nodes) : nodes, result: valid(nodes) });
                const complete = (didApply: boolean) => {
                    pendingCommits--; if (finished && !pendingCommits) pending.delete(request);
                    if (didApply && valid()) applied?.();
                };
                if (!commitCanvasNodes(ports.setNodes, reduce, complete)) {
                    fallbackChecks.push({ accepted, complete: () => complete(true) });
                    ports.setNodes(nodes => reduce(nodes).nodes);
                    // 普通 setter 无回执：以已提交快照观察释放，不能在 updater 内清理请求。
                    request.observe?.(read().nodes);
                }
            };
            return {
                valid,
                finish() { finished = true; if (!pendingCommits) pending.delete(request); },
                patch(patch: Partial<CanvasNode>) {
                    const accepted = (nodes: CanvasNode[]) => {
                        const node = nodes.find(item => item.id === request.id);
                        const settings = node?.settings || {};
                        return !!node && Object.entries(patch).every(([key, value]) => key === 'settings'
                            ? Object.entries(patch.settings || {}).every(([setting, next]) => next === undefined
                                ? !(setting in settings) : Object.is(settings[setting], next))
                            : Object.is((node as unknown as Record<string, unknown>)[key], value));
                    };
                    commit(nodes => applyNodePatches(nodes, [{ nodeId: request.id, updates: patch }], new Set()), accepted);
                },
                append(node: CanvasNode, applied?: () => void) { commit(nodes => [...nodes, node], nodes => nodes.some(item => item.id === node.id), applied); },
            };
        },
    };
}
export type PreviewAction = ReturnType<ReturnType<typeof createPreviewActionScope>['begin']>;
