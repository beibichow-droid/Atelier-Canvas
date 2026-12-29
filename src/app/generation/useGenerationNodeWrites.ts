import { startTransition, useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';
import { cancelDeferredCanvasUpdatesForNode, deferCanvasReactUpdate, isCanvasBackgroundWorkPaused } from '../../utils/canvasDragState';
import { enqueueGenerationTerminalCommit } from '../../utils/generationTerminalCommitQueue';
import { isCanvasGenerationOrphanedAfterProjectOpen } from '../../utils/projectOpenGenerationReconcile';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import {
    discardStudioCanvasNode, isStudioCanvasParked, readStudioCanvasProjectId, registerStudioCanvasLiveApply,
    trackStudioCanvasNode, writeStudioCanvasBackground,
} from './canvasGenerationBackground';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { commitCanvasNodes } from '../nodeCommands/useCanvasDocumentState';
import { createGenerationNodeWriteController } from './generationNodeWriteController';
import { mergeGenerationRunningNode, mergeGenerationTerminalNode } from './generationNodePatch';
import { type GenerationNodeWriteRuntime, type GenerationWriteGuard } from './generationNodeWriteTypes';

export const allowGenerationCanvasWrite = () => true;
export function useGenerationNodeWrites(nodes: CanvasNode[], nodesMap: Map<string, CanvasNode>, setNodes: GenerationNodeWriteRuntime['setNodes'],
    valid: GenerationWriteGuard, canvasBackground = true, backgroundProjectId?: string) {
    const latest = useRef({ byId: nodesMap, indexes: new Map<string, number>(), setNodes });
    useLayoutEffect(() => { latest.current = { byId: nodesMap,
        indexes: new Map(nodes.map((node, index) => [node.id, index])), setNodes }; }, [nodes, nodesMap, setNodes]);
    const [controller] = useState(() => createGenerationNodeWriteController({
        getNode: (id) => latest.current.byId.get(id), setNodes: (action) => latest.current.setNodes(action),
        getIndex: (id) => latest.current.indexes.get(id),
        commitNodes: (reduce, receive) => commitCanvasNodes(latest.current.setNodes, reduce, receive),
        interacting: canvasBackground ? isCanvasBackgroundWorkPaused : () => false, schedule: enqueueGenerationTerminalCommit,
        defer: deferCanvasReactUpdate, transition: startTransition, cancelDeferred: cancelDeferredCanvasUpdatesForNode,
        visual: canvasBackground ? setNodeGeneratingVisual : () => {},
        orphaned: canvasBackground ? isCanvasGenerationOrphanedAfterProjectOpen : () => false,
        progressActive: (id) => taskRuntimeStore.getNodeGeneratingSnapshot(id),
        progress: (id, value) => { taskRuntimeStore.updateLatestProgressForNode(id, value); },
        projectId: backgroundProjectId ? () => backgroundProjectId : canvasBackground ? readStudioCanvasProjectId : undefined,
        backgroundWrite: canvasBackground || backgroundProjectId ? writeStudioCanvasBackground : undefined,
        trackCanvasNode: canvasBackground ? trackStudioCanvasNode : undefined,
        parked: canvasBackground || backgroundProjectId ? isStudioCanvasParked : undefined,
        headless: !!backgroundProjectId,
    }));
    useLayoutEffect(() => canvasBackground ? registerStudioCanvasLiveApply((projectId, nodeId, patch) => {
        latest.current.setNodes((previous) => {
            if (readStudioCanvasProjectId() !== projectId) return previous;
            const index = previous.findIndex((item) => item.id === nodeId);
            if (index < 0) return previous;
            const node = previous[index];
            const next = patch.isGenerating === false || patch.settings?.isGenerating === false
                ? mergeGenerationTerminalNode(node, patch) : mergeGenerationRunningNode(node, patch, true);
            if (next === node) return previous;
            const updated = previous.slice();
            updated[index] = next;
            return updated;
        });
    }) : undefined, [canvasBackground]);
    useLayoutEffect(() => { controller.activate(); return () => controller.dispose(); }, [controller]);
    useLayoutEffect(() => { controller.observeNodes(nodes); }, [controller, nodes]);
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => controller.update(id, patch, valid), [controller, valid]);
    const bind = useCallback(controller.bind, [controller]);
    const cancel = useCallback((id: string) => {
        controller.cancel(id);
        if (canvasBackground) discardStudioCanvasNode(id);
    }, [controller, canvasBackground]);
    return { updateNode, bind, cancel };
}
