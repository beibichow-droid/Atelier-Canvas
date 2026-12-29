// 反向批量连接节点管理 Hook
// 通过 Shift + 框选检测多个节点，计算统一连接点位置

import { useMemo } from 'react';
import type { CanvasNode } from '../types';
import { computeBatchSelectionBounds } from '../utils/batchConnectionSelection';

interface ReverseBatchSelection {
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

interface UseReverseBatchSelectionParams {
  nodes: CanvasNode[];
  selectedNodeIds: Set<string>;
  // 通过外部控制显示
  isActive: boolean;
}

export const useReverseBatchSelection = ({
  nodes,
  selectedNodeIds,
  isActive,
}: UseReverseBatchSelectionParams): ReverseBatchSelection | null => {
  
  // 计算多选节点的包围盒和连接点位置
  const reverseBatchSelection = useMemo(() => {
    // 只有在激活状态且选中多个节点时才计算
    if (!isActive || selectedNodeIds.size < 2) {
      return null;
    }

    // 筛选出选中的节点
    const selectedNodes = nodes.filter(node => 
      selectedNodeIds.has(node.id)
    );

    // 至少需要 2 个节点
    if (selectedNodes.length < 2) {
      return null;
    }

    const computed = computeBatchSelectionBounds(selectedNodes);
    if (!computed) return null;

    const { bounds, minX, minY } = computed;

    // 计算连接点位置（包围盒左侧中心，向左偏移 30px）
    // 反向连接：从左侧拖拽源节点到这些目标节点
    const dialPosition = {
      x: minX - 30,
      y: minY + bounds.height / 2,
    };

    return {
      nodeIds: [...new Set(selectedNodes.map(n => n.id))],
      bounds,
      dialPosition,
    };
  }, [nodes, selectedNodeIds, isActive]);

  return reverseBatchSelection;
};
