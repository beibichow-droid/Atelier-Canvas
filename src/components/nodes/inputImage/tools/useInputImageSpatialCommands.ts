import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../../../types';
import type { MoveObjectDataV1 } from '../../../../types/moveObject';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { useGenerationDocumentToken } from '../../../../app/generation/useGenerationDocumentToken';
import { commitCanvasNodes } from '../../../../app/nodeCommands/useCanvasDocumentState';
import { buildPanoramaExportNode } from '../../../../utils/panorama/buildPanoramaExportNode';
import { showAppToast } from '../../../../utils/appToastBridge';
import { mediaIdentity } from '../media/mediaDocument';

export type InputImageSpatialPorts = {
    node: CanvasNode;
    nodes?: CanvasNode[];
    documentSession?: GenerationDocumentSession;
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    generateId?: () => string;
    createDownstream: (options: { settingsPatch: Record<string, unknown>; valid: () => boolean; sourceIdentity: string }) => void;
    closeMove: () => void;
};
const spatialIO = {
    buildPanorama: buildPanoramaExportNode,
    moveConfirmed: (detail: { nodeId: string; summary: string; json: string }) =>
        window.dispatchEvent(new CustomEvent('moveObjectDataConfirmed', { detail })),
    exported: () => showAppToast('success', '已导出当前视角并创建图片节点', 5000),
};

/** Bind callbacks before child-panel awaits, so an old panel cannot act on a replacement image. */
export function createInputImageSpatialCommands(source: CanvasNode, get: () => InputImageSpatialPorts,
    currentLifetime: () => object | null, io = spatialIO) {
    const identity = mediaIdentity(source), documentSession = get().documentSession;
    const origin = documentSession?.lease();
    const begin = () => {
        const lifetime = currentLifetime();
        return () => lifetime !== null && currentLifetime() === lifetime && get().documentSession === documentSession &&
            (!origin || origin.isCurrent()) && mediaIdentity(get().node) === identity;
    };
    const hasSource = (nodes: CanvasNode[]) => nodes.some(node => mediaIdentity(node) === identity);
    const commit = (valid: () => boolean, reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: boolean },
        receive: (applied: boolean) => void) => {
        const ports = get();
        const guarded = (nodes: CanvasNode[]) => valid() && hasSource(nodes)
            ? reduce(nodes) : { nodes, result: false };
        const acknowledged = (applied: boolean) => { if (applied && valid()) receive(true); };
        if (commitCanvasNodes(ports.setNodes, guarded, acknowledged)) return;
        // Standalone compatibility: plan against the latest supplied nodes, as edit-layer commands do.
        // App uses the acknowledgement-capable writer above; no effects run inside either updater.
        const planned = guarded(ports.nodes || [ports.node]);
        if (!planned.result) return;
        if (ports.setNodes) ports.setNodes(nodes => guarded(nodes).nodes);
        else {
            const changed = planned.nodes.find(node => node.id === source.id);
            if (changed && changed !== ports.node) ports.updateNode(source.id, { settings: changed.settings });
        }
        acknowledged(planned.result);
    };
    const patchSource = (settings: Record<string, unknown>, valid: () => boolean, receive: () => void) => {
        commit(valid, nodes => ({
            nodes: nodes.map(node => node.id === source.id ? { ...node, settings: { ...node.settings, ...settings } } : node),
            result: true,
        }), receive);
    };
    return {
        onMovePlatformChange(group: string) {
            const valid = begin(); if (!valid()) return;
            patchSource({ moveObjectPlatformGroup: group }, valid, () => {});
        },
        onMoveConfirmed(jsonString: string, data: MoveObjectDataV1) {
            const valid = begin(); if (!valid()) return;
            patchSource({ moveObjectData: jsonString }, valid, () => {
                get().closeMove();
                const sr = data.source.rect, tr = data.target.rect;
                io.moveConfirmed({ nodeId: source.id, json: jsonString, summary: [
                    `主体：${data.subject.label}`,
                    `源区域(px)：x=${sr.x}, y=${sr.y}, w=${sr.w}, h=${sr.h}`,
                    `目标区域(px)：x=${tr.x}, y=${tr.y}, w=${tr.w}, h=${tr.h}`,
                ].join('\n') });
                queueMicrotask(() => {
                    if (!valid()) return;
                    commit(valid, nodes => ({ nodes, result: true }), () => {
                        get().createDownstream({ settingsPatch: { moveObjectData: jsonString }, valid, sourceIdentity: identity });
                    });
                });
            });
        },
        onPanoramaExport: get().setNodes && get().generateId ? async (dataUrl: string, w: number, h: number) => {
            const valid = begin(); if (!valid()) return;
            const ports = get(), current = ports.node;
            try {
                const built = await io.buildPanorama({ dataUrl, pixelW: w, pixelH: h,
                    nodeName: `${current.nodeName || '图片'}-全景截图`, baseX: current.x + current.width + 20,
                    baseY: current.y, sourceNodeId: source.id, generateId: ports.generateId! });
                if (!valid()) return;
                commit(valid, nodes => ({ nodes: [...nodes, built], result: true }), () => io.exported());
            } catch (error) { if (valid()) throw error; }
        } : undefined,
    };
}

export function useInputImageSpatialCommands(ports: InputImageSpatialPorts, io = spatialIO) {
    const latest = useRef(ports); latest.current = ports;
    const lifetime = useRef<object | null>(null);
    useLayoutEffect(() => { lifetime.current = {}; return () => { lifetime.current = null; }; }, []);
    const documentToken = useGenerationDocumentToken(ports.documentSession);
    return useMemo(() => createInputImageSpatialCommands(ports.node, () => latest.current, () => lifetime.current, io),
        [ports.node, ports.documentSession, documentToken, ports.setNodes, ports.generateId, io]);
}
