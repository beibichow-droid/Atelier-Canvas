import type { CanvasNode, Connection } from '../types';

interface ResolveGenerationPreviewTargetOptions {
  sourceNode: CanvasNode;
  connections: Connection[];
  nodes: CanvasNode[];
  initialPreviewId?: string;
}

/**
 * 完成态只回填一个用户目标预览：显式选择 > 本次生成目标 > 自动创建目标 > 当前连线。
 * 每个候选都必须仍是现存 preview，避免旧 ID 吞掉当前有效连线；兼容历史项目中的反向连线。
 */
export function resolveGenerationPreviewTargetIds({
  sourceNode,
  connections,
  nodes,
  initialPreviewId,
}: ResolveGenerationPreviewTargetOptions): string[] {
  const nodesById = new Map(nodes.map((node) => [String(node.id), node]));
  const isPreview = (id: unknown): id is string =>
    typeof id === 'string' && nodesById.get(id)?.type === 'preview';
  const settings = (sourceNode.settings ?? {}) as Record<string, unknown>;

  const explicitCandidates = [
    settings.selectedPreviewId,
    initialPreviewId,
    settings._autoCreatedPreviewId,
  ];
  for (const candidate of explicitCandidates) {
    if (isPreview(candidate)) return [candidate];
  }

  const connected: string[] = [];
  for (const connection of connections) {
    if (connection.from === sourceNode.id && isPreview(connection.to)) {
      connected.push(connection.to);
    } else if (connection.to === sourceNode.id && isPreview(connection.from)) {
      connected.push(connection.from);
    }
  }
  const unique = [...new Set(connected)];
  return unique.length > 0 ? [unique[unique.length - 1]] : [];
}
