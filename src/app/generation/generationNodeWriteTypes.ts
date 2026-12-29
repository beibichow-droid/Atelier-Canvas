import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';

export type GenerationWriteGuard = (nodes?: CanvasNode[]) => boolean;
export interface GenerationNodeWriteRuntime {
    getNode(id: string): CanvasNode | undefined;
    getIndex?(id: string): number | undefined;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    commitNodes?<R>(reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: R }, receive: (result: R) => void): boolean;
    interacting(): boolean;
    schedule(key: object, callback: () => void): void;
    defer(callback: () => void, nodeId: string): void;
    transition(callback: () => void): void;
    cancelDeferred(nodeId: string): void;
    visual(nodeId: string, active: boolean): void;
    orphaned(nodeId: string): boolean;
    progressActive(nodeId: string): boolean;
    progress(nodeId: string, value: number): void;
    /** Node was parked because its project left the live document. */
    projectId?(): string | null;
    headless?: boolean;
    parked?(nodeId: string, projectId: string | null): boolean;
    /** Completion for a parked node. Must not write the live canvas. */
    backgroundWrite?(projectId: string | null, nodeId: string, patch: Partial<CanvasNode>, accept?: (node: CanvasNode) => boolean): void;
    trackCanvasNode?(nodeId: string, active: boolean, projectId?: string | null, published?: CanvasNode): void;
}
export interface GenerationNodeWrites {
    // 素材增强可附加当前结果校验；调度执行与 React updater 求值时都重新检查。
    updateNode(id: string, patch: Partial<CanvasNode>, accept?: (node: CanvasNode) => boolean): void;
    setNodes: GenerationNodeWriteRuntime['setNodes'];
    isCurrent: GenerationWriteGuard;
    claimTarget(id: string): void;
    guardSetter<T>(setter: Dispatch<SetStateAction<T>>): Dispatch<SetStateAction<T>>;
}
export type GenerationNodeUpdater = GenerationNodeWrites['updateNode'];
export type ScopedGenerationNodeUpdater = GenerationNodeUpdater & {
    generationProjectId?: string | null;
    generationEffect(id: string, effect: () => void): boolean;
};

export function hasGenerationNodeWriteScope(update: GenerationNodeUpdater): boolean {
    return typeof (update as Partial<ScopedGenerationNodeUpdater>).generationEffect === 'function';
}

/** 媒体辅助函数沿用原 updater 参数，同时保留派发时捕获的界面写入归属。 */
export function runGenerationNodeEffect(update: GenerationNodeUpdater, id: string, effect: () => void): boolean {
    return (update as Partial<ScopedGenerationNodeUpdater>).generationEffect?.(id, effect) ?? false;
}
/** 无 write scope 的旧入口在每次写回（含 await 之后）再查 live；有 scope 的 setter 自身已闸。 */
export function bindGenerationMediaNodeUpdate(
    updateNode: GenerationNodeUpdater,
    live: () => boolean,
): GenerationNodeUpdater {
    if (hasGenerationNodeWriteScope(updateNode)) return updateNode;
    return (id, patch, accept) => {
        if (!live()) return;
        updateNode(id, patch, accept);
    };
}
/** 批量侧输出同时写节点数组和单节点；有 scope 时两支 setter 都不再包。 */
export function bindGenerationMediaCanvasWrites(
    updateNode: GenerationNodeUpdater,
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>,
    live: () => boolean,
): { updateNode: GenerationNodeUpdater; setNodes: Dispatch<SetStateAction<CanvasNode[]>> } {
    if (hasGenerationNodeWriteScope(updateNode)) return { updateNode, setNodes };
    return {
        updateNode: bindGenerationMediaNodeUpdate(updateNode, live),
        setNodes: guardGenerationNodeSetter(setNodes, live),
    };
}
export function generationNodeIndex(runtime: GenerationNodeWriteRuntime, nodes: CanvasNode[], id: string) {
    const index = runtime.getIndex?.(id);
    return index != null && nodes[index]?.id === id ? index : nodes.findIndex((node) => node.id === id);
}
export function guardGenerationNodeSetter(setNodes: GenerationNodeWriteRuntime['setNodes'], valid: GenerationWriteGuard) {
    const guarded: GenerationNodeWriteRuntime['setNodes'] = (action) => {
        if (!valid()) return;
        return setNodes((previous) => !valid(previous) ? previous : typeof action === 'function' ? action(previous) : action);
    };
    return guarded;
}
