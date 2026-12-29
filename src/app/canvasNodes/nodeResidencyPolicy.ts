import type { CanvasNode, NodeGroup } from '../../types';
import { nodeNeedsFullToolUi } from '../../utils/canvasNodeToolActivity';
import { canvasNodeResistsOffscreenCull } from '../../utils/canvasViewportMountPolicy';

export interface NodeResidencyInput {
    nodes: CanvasNode[];
    groups: NodeGroup[];
    selectedNodeId: string | null;
    selectedNodeIds: ReadonlySet<string>;
    connectingNodeIds: ReadonlySet<string>;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    editingNodeId: string | null;
    focusEditActiveSourceNodeId?: string | null;
    selectionDragIds?: ReadonlySet<string>;
}

/** Residency protects gestures and active tools; it does not expand graph neighbours. */
export function collectNodeResidency(input: NodeResidencyInput): Set<string> {
    const ids = new Set([...input.selectedNodeIds, ...input.connectingNodeIds, ...(input.selectionDragIds ?? [])]);
    for (const id of [input.selectedNodeId, input.dragNodeId, input.resizingNodeId, input.editingNodeId]) {
        if (id) ids.add(id);
    }
    const live = new Set<string>();
    for (const node of input.nodes) {
        live.add(node.id);
        if (nodeNeedsFullToolUi(node, input.focusEditActiveSourceNodeId)) ids.add(node.id);
        // Agent / 文字节点流式写在组件内：屏外卸树会 abort，拖回来只剩上一次旧输出
        if (canvasNodeResistsOffscreenCull(node)) ids.add(node.id);
    }
    for (const id of ids) if (!live.has(id)) ids.delete(id);
    // 收纳夹卸树；叠卡成员留作隐形锚点，避免上下游连线丢端点。
    for (const group of input.groups) {
        if (!group.collapsed || group.stackMode === 'card') continue;
        for (const id of group.nodeIds) ids.delete(id);
    }
    return ids;
}

export function getEditingCanvasNodeId(element: Element | null): string | null {
    if (!element || !(element.matches('input, textarea') || element.closest('[contenteditable="true"]'))) return null;
    return element.closest('[data-node-id]')?.getAttribute('data-node-id') || null;
}
