import type { CanvasNode, Connection } from '../types';
import { extractInputImageAssetFingerprint } from './canvasAgentInputImageReuse';
import { canvasAgentImageRevision } from './canvasAgentImageDesign';
import { hasCanvasGenerationOutput } from './resolveNodeReferenceUrl';

export type CanvasAgentRecentChange = {
  id: string;
  type: string;
  nodeId?: string;
  summary: string;
  at: number;
  revision: number;
};

export type CanvasAgentRevisionTracker = {
  revision: number;
  sequence: number;
  initialized: boolean;
  nodeSignatures: Map<string, string>;
  connectionSignatures: Set<string>;
  recentChanges: CanvasAgentRecentChange[];
};

const MAX_RECENT_CHANGES = 20;

/** 超长字符串（MB 级 base64 媒体）不再逐字符哈希，只采头尾+长度，避免每次快照 O(n) 扫描 */
const LARGE_TEXT_SAMPLE_LIMIT = 64 * 1024;
const LARGE_TEXT_SAMPLE_CHARS = 1024;

function hashFullText(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function hashText(value: unknown): number {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  if (text.length > LARGE_TEXT_SAMPLE_LIMIT) {
    const head = hashFullText(text.slice(0, LARGE_TEXT_SAMPLE_CHARS));
    const tail = hashFullText(text.slice(-LARGE_TEXT_SAMPLE_CHARS));
    // 头尾 + 长度混淆：整体替换 / URL 变化必然改变结果
    return (head ^ Math.imul(tail, 31) ^ Math.imul(text.length, 2654435761)) >>> 0;
  }
  return hashFullText(text);
}

function nodeSignature(node: CanvasNode): string {
  const settings = (node.settings || {}) as Record<string, unknown>;
  const reference = node.type === 'input-image' || node.type === 'preview'
    ? extractInputImageAssetFingerprint(node) : null;
  const previewCount =
    (Array.isArray(node.previewMjImages) ? node.previewMjImages.length : 0) +
    (Array.isArray(node.previewMjVideos) ? node.previewMjVideos.length : 0);
  return JSON.stringify([
    node.type,
    node.nodeName || '',
    node.x,
    node.y,
    node.width,
    node.height,
    node.isGenerating === true,
    hashText(node.errorMsg),
    hashText(node.prompt),
    hashText(node.content),
    hashText(settings.text),
    hashText(settings.outputContent),
    previewCount,
    settings.model || '',
    ...(node.type === 'gen-3d' ? [settings.threeDMaterial, settings.threeDFaceCount, settings.threeDInputImageType, settings.threeDOutputType,
      settings.isPano, hasCanvasGenerationOutput(node)] : []),
    settings.ratio || '',
    settings.resolution || '',
    // These fields are exposed by safe snapshots and must invalidate shared cached reads.
    settings.duration ?? null,
    Array.isArray(settings.generatedImages) ? settings.generatedImages.length : 0,
    reference?.assetId || '',
    Boolean(reference?.ossUrl),
    // 补齐此前遗漏、但 Agent 常改的字段：平台组/资产角色/版本组/备注/参考图配置
    settings.platformGroup || '',
    node.projectAssetRole || settings.projectAssetRole || '',
    node.projectVersionGroup || settings.projectVersionGroup || '',
    node.projectAssetNote || settings.projectAssetNote || '',
    Array.isArray(settings.referenceImages) ? settings.referenceImages.length : 0,
    Array.isArray(settings.inputImageOrder) ? settings.inputImageOrder.length : 0,
    canvasAgentImageRevision(node),
    settings._agentDesign,
    settings._agentRevisionOf,
    settings._agentVisualFacts,
  ]);
}

function connectionSignature(connection: Connection): string {
  return JSON.stringify([connection.id, connection.from, connection.to, connection.inputType || '', connection.referenceRole || '']);
}

function pushChange(
  tracker: CanvasAgentRevisionTracker,
  type: string,
  summary: string,
  nodeId?: string,
): void {
  tracker.sequence += 1;
  tracker.recentChanges.push({
    id: `canvas-change-${tracker.revision}-${tracker.sequence}`,
    type,
    nodeId,
    summary,
    at: Date.now(),
    revision: tracker.revision,
  });
  if (tracker.recentChanges.length > MAX_RECENT_CHANGES) {
    tracker.recentChanges.splice(0, tracker.recentChanges.length - MAX_RECENT_CHANGES);
  }
}

export function createCanvasAgentRevisionTracker(): CanvasAgentRevisionTracker {
  return {
    revision: 1,
    sequence: 0,
    initialized: false,
    nodeSignatures: new Map(),
    connectionSignatures: new Set(),
    recentChanges: [],
  };
}

export function captureCanvasAgentRevision(
  tracker: CanvasAgentRevisionTracker,
  nodes: CanvasNode[],
  connections: Connection[],
): { stateVersion: number; recentChanges: CanvasAgentRecentChange[] } {
  const nextNodes = new Map(nodes.map((node) => [node.id, nodeSignature(node)]));
  const nextConnections = new Set(connections.map(connectionSignature));

  if (!tracker.initialized) {
    tracker.initialized = true;
    tracker.nodeSignatures = nextNodes;
    tracker.connectionSignatures = nextConnections;
    return { stateVersion: tracker.revision, recentChanges: [] };
  }

  const addedNodes = nodes.filter((node) => !tracker.nodeSignatures.has(node.id));
  const removedNodeIds = [...tracker.nodeSignatures.keys()].filter((id) => !nextNodes.has(id));
  const updatedNodes = nodes.filter((node) => {
    const previous = tracker.nodeSignatures.get(node.id);
    return previous != null && previous !== nextNodes.get(node.id);
  });
  const addedConnections = [...nextConnections].filter((signature) => !tracker.connectionSignatures.has(signature));
  const removedConnections = [...tracker.connectionSignatures].filter((signature) => !nextConnections.has(signature));

  const changed =
    addedNodes.length > 0 ||
    removedNodeIds.length > 0 ||
    updatedNodes.length > 0 ||
    addedConnections.length > 0 ||
    removedConnections.length > 0;

  if (changed) {
    tracker.revision += 1;
    for (const node of addedNodes.slice(0, 6)) {
      pushChange(tracker, 'node_added', `新增 ${node.type} 节点${node.nodeName ? `「${node.nodeName}」` : ''}`, node.id);
    }
    for (const nodeId of removedNodeIds.slice(0, 6)) {
      pushChange(tracker, 'node_removed', '删除节点', nodeId);
    }
    for (const node of updatedNodes.slice(0, 8)) {
      pushChange(tracker, 'node_updated', `更新 ${node.type} 节点`, node.id);
    }
    if (addedConnections.length > 0) {
      pushChange(tracker, 'connections_added', `新增 ${addedConnections.length} 条连线`);
    }
    if (removedConnections.length > 0) {
      pushChange(tracker, 'connections_removed', `移除 ${removedConnections.length} 条连线`);
    }
  }

  tracker.nodeSignatures = nextNodes;
  tracker.connectionSignatures = nextConnections;
  return {
    stateVersion: tracker.revision,
    recentChanges: tracker.recentChanges.map((change) => ({ ...change })),
  };
}
