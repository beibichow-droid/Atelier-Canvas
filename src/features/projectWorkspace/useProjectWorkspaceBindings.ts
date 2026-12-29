import { useEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';
import { registerWorkspaceCanvasBridge } from './workspaceCanvasAgent';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import { planHdUpscaleLink } from './workspaceCanvasTools';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { studioActivitySnapshot } from '../../app/studioShell/studioActivity';
import { findWorkspaceCanvasCopy, workspaceCanvasCopies } from './workspaceDiskFiles';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import type { ProjectWorkspaceProps, WorkspaceCanvasPorts } from './workspaceTypes';

type Options = {
    projectId: string | null;
    projectName: string;
    document: GenerationDocumentSession;
    openProject: (id: string, name?: string) => Promise<boolean>;
    flushAutosave: () => Promise<boolean>;
    hasPendingChanges: () => boolean;
    nodes: readonly CanvasNode[];
    groups: readonly NodeGroup[];
    nodesRef: { current: CanvasNode[] };
    connectionsRef: { current: Connection[] };
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    /** 画布 Agent 执行桥：工作台对话用它像画布 MCP 一样操作画布。 */
    canvasBridgeRef?: { current: CanvasChatAgentBridge | null };
    generateId: () => string;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    setSelectedNodeId: (id: string | null) => void;
    setSelectedNodeIds: (ids: Set<string>) => void;
    centerViewToNode: (node: CanvasNode) => void;
    sendLocalSkillImageToCanvas: (payload: { rootPath: string; relPath: string }, client?: { x: number; y: number }, world?: { x: number; y: number }) => Promise<void>;
    isDark: boolean;
};

/** 画布刚从 hidden 切回时视口尺寸还没更新，等两帧再落点或居中。 */
function afterCanvasShown(run: () => void): void {
    goStudioCanvas();
    requestAnimationFrame(() => requestAnimationFrame(run));
}

/**
 * 把 App 里散落的画布句柄收成工作台需要的端口。
 * 回调经 ref 读最新值，端口对象只随节点、分组和项目变化。对话不经过 App。
 */
export function useProjectWorkspaceBindings(options: Options): ProjectWorkspaceProps {
    const latest = useRef(options);
    latest.current = options;
    const bridgeRef = options.canvasBridgeRef;
    useEffect(() => (bridgeRef ? registerWorkspaceCanvasBridge(bridgeRef) : undefined), [bridgeRef]);
    /** 画布顶栏 HD 同款：复用或新建相连的图片增强节点，选中并居中，用户在节点上选模型后生成。 */
    const upscale = (nodeId: string) => {
        const current = latest.current;
        const source = current.nodesRef.current.find(node => node.id === nodeId);
        if (!source) return;
        const plan = planHdUpscaleLink(source, current.nodesRef.current, current.connectionsRef.current, current.generateId);
        let target: CanvasNode;
        if (plan.kind === 'existing') {
            current.updateNode(plan.nodeId, plan.patch);
            target = { ...current.nodesRef.current.find(node => node.id === plan.nodeId)!, ...plan.patch };
        } else {
            current.setNodes(previous => [...previous, plan.node]);
            current.setConnections(previous => [...previous, plan.connection]);
            target = plan.node;
        }
        current.setSelectedNodeId(target.id);
        current.setSelectedNodeIds(new Set([target.id]));
        afterCanvasShown(() => current.centerViewToNode(target));
    };
    const commands = useMemo<Omit<WorkspaceCanvasPorts, 'projectId' | 'projectName' | 'nodes' | 'groups'>>(() => ({
        updateNode: (nodeId: string, updates: Partial<CanvasNode>) => latest.current.updateNode(nodeId, updates),
        locateNode: (nodeId: string) => {
            const node = latest.current.nodesRef.current.find(item => item.id === nodeId);
            if (!node) return;
            latest.current.setSelectedNodeId(nodeId);
            latest.current.setSelectedNodeIds(new Set([nodeId]));
            afterCanvasShown(() => latest.current.centerViewToNode(node));
        },
        upscaleNode: (nodeId: string) => upscale(nodeId),
        sendToCanvas: async (target, rootPath, plan, isWorkspaceCurrent) => {
            const current = latest.current;
            const source = current.document.lease();
            const targetId = target.id || source.projectId;
            const check = (isCurrent: () => boolean) => {
                if (!isWorkspaceCurrent() || !isCurrent()) throw new Error('项目已切换或画布尚未就绪，请重新发送');
            };
            check(source.isCurrent);
            const switching = targetId !== source.projectId;
            const { prepareWorkspaceCanvasImage, buildWorkspaceCanvasSend } = await import('./workspaceCanvasSend');
            const copies = workspaceCanvasCopies(switching ? [] : current.nodesRef.current, rootPath);
            const images = new Map<string, Awaited<ReturnType<typeof prepareWorkspaceCanvasImage>>>();
            for (const item of plan.items) {
                check(source.isCurrent);
                if (item.markdown !== undefined || images.has(item.relPath) || findWorkspaceCanvasCopy(copies, item.file)) continue;
                images.set(item.relPath, await prepareWorkspaceCanvasImage(rootPath, item));
            }
            check(source.isCurrent);
            if (switching) {
                if (studioActivitySnapshot().canvas.has(target.id)) throw new Error('目标画布正在执行任务，请等待完成后再发送');
                if (current.hasPendingChanges() && !await current.flushAutosave()) {
                    throw new Error('当前画布保存尚未完成，请稍后重试');
                }
                check(source.isCurrent);
                if (!await current.openProject(target.id, target.name)) throw new Error('无法打开目标画布，请重新选择');
                // 等项目切换提交和打开流程的 clean 标记结束，再插入节点。
                await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            }
            const lease = switching ? current.document.lease() : source;
            check(() => lease.projectId === targetId && lease.isCurrent());
            const graph = {
                nodes: current.nodesRef.current, connections: current.connectionsRef.current,
            };
            const next = buildWorkspaceCanvasSend(rootPath, plan, images, graph, current.generateId);
            if (!next.anchor) throw new Error('没有可发送的内容');
            const anchor = next.anchor;
            flushSync(() => {
                if (next.created) current.setNodes(previous => [...previous, ...next.nodes.slice(graph.nodes.length)]);
                if (next.linked) current.setConnections(previous => [...previous, ...next.connections.slice(graph.connections.length)]);
                current.setSelectedNodeId(anchor.id);
                current.setSelectedNodeIds(new Set([anchor.id]));
            });
            const saved = await current.flushAutosave();
            if (isWorkspaceCurrent() && current.nodesRef.current.some(node => node.id === anchor.id)) {
                afterCanvasShown(() => {
                    if (current.nodesRef.current.some(node => node.id === anchor.id)) latest.current.centerViewToNode(anchor);
                });
            }
            return { created: next.created, linked: next.linked, videosCreated: next.videosCreated, saved };
        },
        /** 工作区图片先放上画布（与「发送到画布」同一入口），再对新节点接图片增强。 */
        upscaleWorkspaceImage: (rootPath: string, relPath: string) => new Promise<void>((resolve, reject) => {
            const before = new Set(latest.current.nodesRef.current.map(node => node.id));
            afterCanvasShown(() => {
                latest.current.sendLocalSkillImageToCanvas({ rootPath, relPath }).then(() => {
                    // 节点写入在下一帧才进 ref。
                    requestAnimationFrame(() => {
                        const created = latest.current.nodesRef.current.find(node => !before.has(node.id) && node.type === 'input-image');
                        if (!created) { reject(new Error('图片未能放上画布')); return; }
                        upscale(created.id);
                        resolve();
                    });
                }, reject);
            });
        }),
    }), []);
    const canvas = useMemo(() => ({ projectId: options.projectId, projectName: options.projectName, nodes: options.nodes, groups: options.groups, ...commands }),
        [options.projectId, options.projectName, options.nodes, options.groups, commands]);
    return useMemo(() => ({ canvas, isDark: options.isDark }), [canvas, options.isDark]);
}
