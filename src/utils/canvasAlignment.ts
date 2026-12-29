/**
 * 画布节点对齐工具（轻量）
 * 参考 ComfyUI-Align 的行为，对选中节点做：
 * 左/右/上/下/水平居中/垂直居中/水平分布/垂直分布/组合分布/统一尺寸
 */

import type { CanvasNode, Connection } from '../types';

// 对齐模式枚举，尽量覆盖 ComfyUI-Align 的对齐 / 分布 / 拉伸场景（仅节点几何层面）
/** 框选工具条「整理」：宫格 / 水平 / 垂直 */
export type ArrangeMode = 'grid' | 'horizontal' | 'vertical';

/** 与 calculateBoxSelectBounds / BOX_SELECT_FRAME_PADDING 一致（贴齐节点外沿） */
const SELECTION_FRAME_PADDING = 0;

/** 整理锚点：以框选包围框（工具条附着处）为基准，避免按某个离群节点重排后整组跳位 */
export type ArrangeAnchor = {
  x: number;
  y: number;
  centerX: number;
};

export function getArrangeAnchorFromSelectionFrame(frame: {
  x: number;
  y: number;
  width: number;
  height: number;
}): ArrangeAnchor {
  return {
    x: frame.x + SELECTION_FRAME_PADDING,
    y: frame.y + SELECTION_FRAME_PADDING,
    centerX: frame.x + frame.width / 2,
  };
}

function sortSelectedReadingOrder(selected: CanvasNode[]): CanvasNode[] {
  return [...selected].sort((a, b) => {
    if (Math.abs(a.y - b.y) > 24) return a.y - b.y;
    return a.x - b.x;
  });
}

export type AlignMode =
  // 基础对齐
  | 'align-left'
  | 'align-right'
  | 'align-top'
  | 'align-bottom'
  | 'align-center-x'
  | 'align-center-y'
  // 纯等间距分布（保持当前对齐方式）
  | 'distribute-horizontal'
  | 'distribute-vertical'
  // 分布 + 对齐组合（类似 Horizontal Top Align Distribution 等）
  | 'distribute-horizontal-top'
  | 'distribute-horizontal-center-y'
  | 'distribute-horizontal-bottom'
  | 'distribute-vertical-left'
  | 'distribute-vertical-center-x'
  | 'distribute-vertical-right'
  // 简化版“拉伸”：统一宽度 / 高度
  | 'match-width'
  | 'match-height';

// 尽量贴近 ComfyUI-Align 的默认间距（大概值）
const H_SPACING = 42; // 水平节点间距（宽度 + 间隙）
const V_SPACING = 62; // 垂直节点间距（高度 + 间隙）

// 选中节点中的“参考节点”：
// - 如果有 primaryId，则优先使用该节点
// - 否则使用几何上最靠左上（minY，再 minX）的节点，贴合「框选后第一个」的直觉
function getPrimaryNode(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  primaryId?: string
): CanvasNode | null {
  const selected = nodes.filter((n) => selectedNodeIds.has(n.id));
  if (selected.length === 0) return null;

  if (primaryId) {
    const byId = selected.find((n) => n.id === primaryId);
    if (byId) return byId;
  }

  return selected.reduce((best, cur) => {
    if (cur.y < best.y) return cur;
    if (cur.y === best.y && cur.x < best.x) return cur;
    return best;
  }, selected[0]);
}

export function applyAlignment(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  mode: AlignMode,
  primaryNodeId?: string
): CanvasNode[] {
  const selected = nodes.filter((n) => selectedNodeIds.has(n.id));
  if (selected.length < 2) return nodes;

  // 组合型模式：先分布再做一次基础对齐
  if (
    mode === 'distribute-horizontal-top' ||
    mode === 'distribute-horizontal-center-y' ||
    mode === 'distribute-horizontal-bottom'
  ) {
    const distributed = applyDistribution(nodes, selectedNodeIds, 'distribute-horizontal');
    const alignMode =
      mode === 'distribute-horizontal-top'
        ? 'align-top'
        : mode === 'distribute-horizontal-bottom'
        ? 'align-bottom'
        : 'align-center-y';
    return applyBasicAlign(distributed, selectedNodeIds, alignMode, primaryNodeId);
  }

  if (
    mode === 'distribute-vertical-left' ||
    mode === 'distribute-vertical-center-x' ||
    mode === 'distribute-vertical-right'
  ) {
    const distributed = applyDistribution(nodes, selectedNodeIds, 'distribute-vertical');
    const alignMode =
      mode === 'distribute-vertical-left'
        ? 'align-left'
        : mode === 'distribute-vertical-right'
        ? 'align-right'
        : 'align-center-x';
    return applyBasicAlign(distributed, selectedNodeIds, alignMode, primaryNodeId);
  }

  if (mode === 'distribute-horizontal' || mode === 'distribute-vertical') {
    return applyDistribution(nodes, selectedNodeIds, mode);
  }

  return applyBasicAlign(nodes, selectedNodeIds, mode, primaryNodeId);
}

function applyBasicAlign(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  mode:
    | 'align-left'
    | 'align-right'
    | 'align-top'
    | 'align-bottom'
    | 'align-center-x'
    | 'align-center-y'
    | 'match-width'
    | 'match-height',
  primaryNodeId?: string
): CanvasNode[] {
  const selected = nodes.filter((n) => selectedNodeIds.has(n.id));
  if (selected.length < 2) return nodes;

  // 以“主选中节点”为参照：优先使用 primaryId，否则使用框选区域中几何位置最靠左上的那个
  const primary = getPrimaryNode(nodes, selectedNodeIds, primaryNodeId);

  const minX = Math.min(...selected.map((n) => n.x));
  const maxX = Math.max(...selected.map((n) => n.x + n.width));
  const minY = Math.min(...selected.map((n) => n.y));
  const maxY = Math.max(...selected.map((n) => n.y + n.height));
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const maxWidth = Math.max(...selected.map((n) => n.width));
  const maxHeight = Math.max(...selected.map((n) => n.height));

  return nodes.map((node) => {
    if (!selectedNodeIds.has(node.id)) return node;
    switch (mode) {
      case 'align-left':
        return { ...node, x: minX };
      case 'align-right':
        return { ...node, x: maxX - node.width };
      case 'align-top':
        return { ...node, y: minY };
      case 'align-bottom':
        return { ...node, y: maxY - node.height };
      case 'align-center-x':
        return { ...node, x: Math.round(centerX - node.width / 2) };
      case 'align-center-y':
        return { ...node, y: Math.round(centerY - node.height / 2) };
      case 'match-width':
        // 以当前选中节点中的「最大宽度」为参照，保持各自中心点不变
        {
          const refWidth = Math.max(0, maxWidth);
          const center = node.x + node.width / 2;
          const x = Math.round(center - refWidth / 2);
          return { ...node, x, width: refWidth };
        }
      case 'match-height':
        // 以当前选中节点中的「最大高度」为参照，保持各自中心点不变
        {
          const refHeight = Math.max(0, maxHeight);
          const center = node.y + node.height / 2;
          const y = Math.round(center - refHeight / 2);
          return { ...node, y, height: refHeight };
        }
      default:
        return node;
    }
  });
}

function applyDistribution(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  mode: 'distribute-horizontal' | 'distribute-vertical'
): CanvasNode[] {
  const selected = nodes.filter((n) => selectedNodeIds.has(n.id));
  if (selected.length <= 2) return nodes;

  if (mode === 'distribute-horizontal') {
    // 行式排列：从最左节点开始，按照「宽度 + 固定间距」依次排开
    const sorted = [...selected].sort((a, b) => a.x - b.x);
    const first = sorted[0];
    const baseY = first.y; // 与 ComfyUI-Align 一样，使用首个节点的 y 作为基线
    let curX = first.x;

    const idToPos = new Map<string, { x: number; y: number }>();
    sorted.forEach((node) => {
      idToPos.set(node.id, { x: Math.round(curX), y: baseY });
      curX += node.width + H_SPACING;
    });

    return nodes.map((n) => {
      const pos = idToPos.get(n.id);
      return pos ? { ...n, x: pos.x, y: pos.y } : n;
    });
  }

  // 垂直排列：从最上节点开始，按照「高度 + 固定间距」依次排开，水平位置以中心对齐
  const sorted = [...selected].sort((a, b) => a.y - b.y);
  const first = sorted[0];
  const baseCenterX = first.x + first.width / 2;
  let curY = first.y;

  const idToPos = new Map<string, { x: number; y: number }>();
  sorted.forEach((node) => {
    const x = baseCenterX - node.width / 2;
    idToPos.set(node.id, { x: Math.round(x), y: Math.round(curY) });
    curY += node.height + V_SPACING;
  });

  return nodes.map((n) => {
    const pos = idToPos.get(n.id);
    return pos ? { ...n, x: pos.x, y: pos.y } : n;
  });
}

/** 水平排列：锚点为选区内容区左上角（与框选工具条位置一致） */
export function arrangeNodesHorizontal(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  anchor: ArrangeAnchor,
  gap = H_SPACING
): CanvasNode[] {
  const selected = sortSelectedReadingOrder(nodes.filter((n) => selectedNodeIds.has(n.id)));
  if (selected.length < 2) return nodes;

  let curX = anchor.x;
  const baseY = anchor.y;
  const idToPos = new Map<string, { x: number; y: number }>();
  selected.forEach((node) => {
    idToPos.set(node.id, { x: Math.round(curX), y: baseY });
    curX += node.width + gap;
  });

  return nodes.map((node) => {
    const pos = idToPos.get(node.id);
    return pos ? { ...node, x: pos.x, y: pos.y } : node;
  });
}

/** 垂直排列：锚点为选区内容区顶边，水平以包围框中心对齐 */
export function arrangeNodesVertical(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  anchor: ArrangeAnchor,
  gap = V_SPACING
): CanvasNode[] {
  const selected = sortSelectedReadingOrder(nodes.filter((n) => selectedNodeIds.has(n.id)));
  if (selected.length < 2) return nodes;

  let curY = anchor.y;
  const idToPos = new Map<string, { x: number; y: number }>();
  selected.forEach((node) => {
    const x = anchor.centerX - node.width / 2;
    idToPos.set(node.id, { x: Math.round(x), y: Math.round(curY) });
    curY += node.height + gap;
  });

  return nodes.map((node) => {
    const pos = idToPos.get(node.id);
    return pos ? { ...node, x: pos.x, y: pos.y } : node;
  });
}

/** 宫格排列：按实际宽高铺成近似方阵，锚点为选区内容区左上角；传入 orderedIds 时按指定顺序排列 */
export function arrangeNodesGrid(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  anchor?: ArrangeAnchor,
  gap = 42,
  columns?: number,
  rowGap = gap,
  orderedIds?: string[]
): CanvasNode[] {
  const present = nodes.filter((n) => selectedNodeIds.has(n.id));
  const selected = orderedIds && orderedIds.length > 0
    ? (() => {
      const rankMap = new Map<string, number>();
      orderedIds.forEach((id, idx) => {
        if (!rankMap.has(id)) rankMap.set(id, idx);
      });
      return [...present].sort((a, b) => {
        const ra = rankMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const rb = rankMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        if (Math.abs(a.y - b.y) > 24) return a.y - b.y;
        return a.x - b.x;
      });
    })()
    : sortSelectedReadingOrder(present);

  if (selected.length < 2) return nodes;

  const cols = columns && columns > 0
    ? Math.min(selected.length, Math.floor(columns))
    : Math.ceil(Math.sqrt(selected.length));
  const rows = Math.ceil(selected.length / cols);
  const colWidths = Array.from({ length: cols }, () => 0);
  const rowHeights = Array.from({ length: rows }, () => 0);

  selected.forEach((node, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    colWidths[col] = Math.max(colWidths[col], node.width);
    rowHeights[row] = Math.max(rowHeights[row], node.height);
  });

  const minX = Math.min(...selected.map((n) => n.x));
  const minY = Math.min(...selected.map((n) => n.y));
  const originX = anchor?.x ?? minX;
  const originY = anchor?.y ?? minY;

  const colStarts: number[] = [originX];
  for (let c = 1; c < cols; c++) {
    colStarts[c] = colStarts[c - 1] + colWidths[c - 1] + gap;
  }
  const rowStarts: number[] = [originY];
  for (let r = 1; r < rows; r++) {
    rowStarts[r] = rowStarts[r - 1] + rowHeights[r - 1] + rowGap;
  }

  const idToPos = new Map<string, { x: number; y: number }>();
  selected.forEach((node, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    idToPos.set(node.id, {
      x: Math.round(colStarts[col]),
      y: Math.round(rowStarts[row]),
    });
  });

  return nodes.map((node) => {
    const pos = idToPos.get(node.id);
    return pos ? { ...node, x: pos.x, y: pos.y } : node;
  });
}

/** True when at least one connection joins two of the given nodes. */
export function hasConnectionsWithin(selectedNodeIds: Set<string>, connections: Connection[]): boolean {
  return connections.some((c) => c.from !== c.to && selectedNodeIds.has(c.from) && selectedNodeIds.has(c.to));
}

/**
 * 按连线排列：上游在左、下游在右。每条链路（连通的一组节点）占一条横带，
 * 列号 = 从最上游数起的最长路径深度；没有连线的节点放在最下面一行。
 */
export function arrangeNodesFlow(
  nodes: CanvasNode[],
  selectedNodeIds: Set<string>,
  connections: Connection[],
  anchor?: { x: number; y: number },
  gap = H_SPACING,
  rowGap = V_SPACING
): CanvasNode[] {
  const selected = sortSelectedReadingOrder(nodes.filter((n) => selectedNodeIds.has(n.id)));
  if (selected.length < 2) return nodes;
  const order = new Map(selected.map((n, i) => [n.id, i]));
  const byId = new Map(selected.map((n) => [n.id, n]));
  const edges = connections.filter((c) => c.from !== c.to && byId.has(c.from) && byId.has(c.to));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const n of selected) { outgoing.set(n.id, []); incoming.set(n.id, []); }
  const seen = new Set<string>();
  for (const e of edges) {
    const key = `${e.from}->${e.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    outgoing.get(e.from)!.push(e.to);
    incoming.get(e.to)!.push(e.from);
  }

  // Longest-path rank via Kahn; nodes left in a cycle are released in reading order.
  const rank = new Map<string, number>();
  const pending = new Map(selected.map((n) => [n.id, incoming.get(n.id)!.length]));
  const queue = selected.filter((n) => pending.get(n.id) === 0).map((n) => n.id);
  while (rank.size < selected.length) {
    if (queue.length === 0) {
      const next = selected.find((n) => !rank.has(n.id) && !queue.includes(n.id))!;
      queue.push(next.id);
    }
    const id = queue.shift()!;
    if (rank.has(id)) continue;
    const preds = incoming.get(id)!.filter((p) => rank.has(p));
    rank.set(id, preds.length ? Math.max(...preds.map((p) => rank.get(p)!)) + 1 : 0);
    for (const to of outgoing.get(id)!) {
      if (rank.has(to)) continue;
      pending.set(to, pending.get(to)! - 1);
      if (pending.get(to)! <= 0) queue.push(to);
    }
  }

  // Weakly connected components, in reading order of their first node.
  const components: CanvasNode[][] = [];
  const isolated: CanvasNode[] = [];
  const visited = new Set<string>();
  for (const start of selected) {
    if (visited.has(start.id)) continue;
    const group: CanvasNode[] = [];
    const stack = [start.id];
    visited.add(start.id);
    while (stack.length) {
      const id = stack.pop()!;
      group.push(byId.get(id)!);
      for (const next of [...outgoing.get(id)!, ...incoming.get(id)!]) {
        if (!visited.has(next)) { visited.add(next); stack.push(next); }
      }
    }
    if (group.length === 1) isolated.push(group[0]);
    else components.push(group);
  }

  const originX = anchor?.x ?? Math.min(...selected.map((n) => n.x));
  let bandTop = anchor?.y ?? Math.min(...selected.map((n) => n.y));
  const idToPos = new Map<string, { x: number; y: number }>();

  for (const group of components) {
    const columns: CanvasNode[][] = [];
    for (const n of group) (columns[rank.get(n.id)!] ??= []).push(n);
    const slot = new Map<string, number>();
    const dense = columns.filter(Boolean);
    dense.forEach((column, ci) => {
      // Keep each node near its upstream nodes so lines cross less.
      const weight = (n: CanvasNode) => {
        const preds = incoming.get(n.id)!.filter((p) => slot.has(p));
        return preds.length ? preds.reduce((sum, p) => sum + slot.get(p)!, 0) / preds.length : order.get(n.id)!;
      };
      column.sort((a, b) => (ci === 0 ? order.get(a.id)! - order.get(b.id)! : weight(a) - weight(b) || order.get(a.id)! - order.get(b.id)!));
      column.forEach((n, i) => slot.set(n.id, i));
    });
    const heightOf = (column: CanvasNode[]) =>
      column.reduce((sum, n) => sum + n.height, 0) + Math.max(0, column.length - 1) * rowGap;
    const bandHeight = Math.max(...dense.map(heightOf));
    let x = originX;
    for (const column of dense) {
      let y = bandTop + (bandHeight - heightOf(column)) / 2;
      for (const n of column) {
        idToPos.set(n.id, { x: Math.round(x), y: Math.round(y) });
        y += n.height + rowGap;
      }
      x += Math.max(...column.map((n) => n.width)) + gap;
    }
    bandTop += bandHeight + rowGap;
  }

  if (isolated.length === 1) {
    idToPos.set(isolated[0].id, { x: Math.round(originX), y: Math.round(bandTop) });
  } else if (isolated.length > 1) {
    const cols = Math.min(5, isolated.length);
    const rows = Math.ceil(isolated.length / cols);
    const colWidths = Array.from({ length: cols }, () => 0);
    const rowHeights = Array.from({ length: rows }, () => 0);
    isolated.forEach((n, index) => {
      const row = Math.floor(index / cols);
      const col = index % cols;
      colWidths[col] = Math.max(colWidths[col], n.width);
      rowHeights[row] = Math.max(rowHeights[row], n.height);
    });
    const colStarts: number[] = [originX];
    for (let c = 1; c < cols; c++) {
      colStarts[c] = colStarts[c - 1] + colWidths[c - 1] + gap;
    }
    const rowStarts: number[] = [bandTop];
    for (let r = 1; r < rows; r++) {
      rowStarts[r] = rowStarts[r - 1] + rowHeights[r - 1] + rowGap;
    }
    isolated.forEach((n, index) => {
      const row = Math.floor(index / cols);
      const col = index % cols;
      idToPos.set(n.id, { x: Math.round(colStarts[col]), y: Math.round(rowStarts[row]) });
    });
  }

  return nodes.map((node) => {
    const pos = idToPos.get(node.id);
    return pos ? { ...node, x: pos.x, y: pos.y } : node;
  });
}

