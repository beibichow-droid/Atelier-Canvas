// 多选节点正向批量连接 Hook
// Shift + 多选且鼠标在选区右侧时，在包围盒右侧显示统一连接点（批量连出）

import { useMemo } from 'react';
import type { CanvasNode } from '../types';
import {
    computeBatchSelectionBounds,
    filterBatchForwardSourceNodes,
} from '../utils/batchConnectionSelection';

interface MultiImageSelection {
  nodeIds: string[];
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  dialPosition: {
    x: number;
    y: number;
  };
}

interface UseMultiImageSelectionParams {
  nodes: CanvasNode[];
  selectedNodeIds: Set<string>;
  // 【修改】不再依赖 isShiftPressed，而是通过外部控制显示
  isActive: boolean;
}

export const useMultiImageSelection = ({
  nodes,
  selectedNodeIds,
  isActive,
}: UseMultiImageSelectionParams): MultiImageSelection | null => {
  
    // 计算多选源节点的包围盒和连接点位置
  const multiImageSelection = useMemo(() => {
    // 只有在激活状态且选中多个节点时才计算
    if (!isActive || selectedNodeIds.size < 2) {
      return null;
    }

    const selectedNodes = nodes.filter((node) => selectedNodeIds.has(node.id));
    const selectedSourceNodes = filterBatchForwardSourceNodes(selectedNodes);

    if (selectedSourceNodes.length < 2) {
      return null;
    }

    const computed = computeBatchSelectionBounds(selectedSourceNodes);
    if (!computed) return null;

    const { bounds, maxX, minY } = computed;

    // 计算连接点位置（包围盒右侧中心，向右偏移 30px）
    const dialPosition = {
      x: maxX + 30,
      y: minY + bounds.height / 2,
    };

    return {
      nodeIds: [...new Set(selectedSourceNodes.map((n) => n.id))],
      bounds,
      dialPosition,
    };
  }, [nodes, selectedNodeIds, isActive]);

  return multiImageSelection;
};
