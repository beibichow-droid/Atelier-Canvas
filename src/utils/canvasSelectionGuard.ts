import { showImmediateCanvasNodeSelection } from './immediateCanvasNodeSelection';

let activeGuard: { nodeId: string; until: number } | null = null;

/** 与 App selectedNodeIds 镜像，供交互选中在热路径判断是否处于多选 */
let mirroredSelectedNodeIds: ReadonlySet<string> = new Set();

type SetStateAction<T> = T | ((prev: T) => T);
type SetStateDispatch<T> = (value: SetStateAction<T>) => void;

export type SelectCanvasNodeOptions = {
    /**
     * true：强制折叠为该节点单选（打开提示词/编辑器等）。
     * false/默认：若已在多选集合中则保持多选，避免框选后拖节点被拆成单选。
     */
    forceSingle?: boolean;
};

/** 同步当前画布多选集合（App / 框选结算时调用） */
export function syncMirroredCanvasSelectedNodeIds(
    ids: ReadonlySet<string> | Iterable<string>,
): void {
    mirroredSelectedNodeIds = ids instanceof Set ? ids : new Set(ids);
}

export function getMirroredCanvasSelectedNodeIds(): ReadonlySet<string> {
    return mirroredSelectedNodeIds;
}

/** 短暂阻止画布空白点击清选中，并在 guard 期间强制保持指定节点选中 */
export function armCanvasNodeSelectionGuard(nodeId: string, durationMs = 500) {
    activeGuard = { nodeId, until: Date.now() + durationMs };
}

/**
 * 交互当下置顶节点。
 * 默认：已在框选/多选中则保持多选（组拖）；打开面板等场景传 forceSingle。
 */
export function selectCanvasNodeForInteraction(
    nodeId: string,
    setSelectedNodeId?: SetStateDispatch<string | null>,
    setSelectedNodeIds?: SetStateDispatch<Set<string>>,
    guardMs = 500,
    options?: SelectCanvasNodeOptions,
): void {
    const forceSingle = options?.forceSingle === true;
    if (
        !forceSingle &&
        mirroredSelectedNodeIds.size > 1 &&
        mirroredSelectedNodeIds.has(nodeId)
    ) {
        // 多选组拖：只挂短暂保护，不折叠选区、不抬升单主选中
        armCanvasNodeSelectionGuard(nodeId, guardMs);
        return;
    }

    armCanvasNodeSelectionGuard(nodeId, guardMs);
    showImmediateCanvasNodeSelection(nodeId);
    setSelectedNodeId?.(nodeId);
    // 已单选同一节点时复用旧 Set，避免打开提示词时无意义的 App 整树协调
    setSelectedNodeIds?.((prev) => {
        if (prev.size === 1 && prev.has(nodeId)) return prev;
        const next = new Set([nodeId]);
        mirroredSelectedNodeIds = next;
        return next;
    });
}

export function getCanvasNodeSelectionGuard(): string | null {
    if (!activeGuard || Date.now() > activeGuard.until) {
        activeGuard = null;
        return null;
    }
    return activeGuard.nodeId;
}

/**
 * 明确的画布手势（例如空白处拖拽平移）开始后释放保护。
 * nodeId 可选；传入时只释放同一节点的保护，避免误清其它并发交互。
 */
export function clearCanvasNodeSelectionGuard(nodeId?: string): void {
    if (!activeGuard) return;
    if (nodeId && activeGuard.nodeId !== nodeId) return;
    activeGuard = null;
}

export function shouldBlockCanvasSelectionClear(): boolean {
    return getCanvasNodeSelectionGuard() != null;
}
