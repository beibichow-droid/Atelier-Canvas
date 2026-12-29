/**
 * Codex 本地桥接：安全画布 state 摘要（禁止 settings / key / token / 完整 prompt 等）
 */
import type { ApiConfig } from '../config/api.types';
import type { CanvasAgentCapabilities } from '../config/canvasAgentCapabilities';
import type { CanvasNode, Connection } from '../types';
import { extractInputImageAssetFingerprint } from './canvasAgentInputImageReuse';
import { isOssPublicHttpUrl } from './globalOssMaterial';
import { deriveCanvasProjectIntelligence, type CanvasProjectIntelligence } from './canvasProjectIntelligence';
import { readShotBreakdownResult, shotBreakdownResultToMarkdown } from './shotBreakdown';
import { readScriptParseResult, scriptParseResultToMarkdown } from './scriptParse';
import { canvasAgentImageRevision, normalizeCanvasAgentImageDesign, readCanvasAgentVisualFacts, type CanvasAgentImageDesign, type CanvasAgentImageRevision } from './canvasAgentImageDesign';
import { canvasAgentModelCapabilities } from './canvasAgentModelCapabilities';
import { isGptImage2OfficialSizeUiModel } from './gptImage2OfficialSize';
import { buildCanvasAgentVisibleModels } from './canvasAgentVisibleModels';
import { readThreeDSettings } from '../features/threeD/threeDModel';
import { hasCanvasGenerationOutput } from './resolveNodeReferenceUrl';

const ERROR_SUMMARY_MAX = 160;

function summarizeError(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= ERROR_SUMMARY_MAX) return trimmed;
  return `${trimmed.slice(0, ERROR_SUMMARY_MAX)}…`;
}

function summarizePublicText(value: unknown, max = 600): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}

export type SafeCanvasAgentState = {
  ok: true;
  version: 1;
  projectId: string | null;
  /** 画布状态修订号；旧调用方未提供时由快照时间兜底 */
  stateVersion?: number;
  updatedAt: number;
  projectName: string;
  view: {
    zoom: number;
    centerX: number;
    centerY: number;
  };
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  nodes: Array<{
    id: string;
    type: string;
    nodeName?: string;
    x: number;
    y: number;
    width: number;
    height: number;
    isGenerating?: boolean;
    errorMsg?: string;
    platformGroup?: string;
    /** 生成节点提示词摘要 */
    promptPreview?: string;
    threeDMaterial?: string;
    threeDFaceCount?: number;
    threeDInputImageType?: string;
    threeDOutputType?: string;
    hasOutput?: boolean;
    /** input-image/preview 是否已有媒体内容 */
    hasMedia?: boolean;
    /** input-image/preview 本地 assetId，供 Agent 复用节点 */
    referenceAssetId?: string;
    generationReferences?: Array<{ nodeId: string; role: string; refId?: string }>;
    design?: CanvasAgentImageDesign;
    revisionOf?: CanvasAgentImageRevision;
    imageRevision?: string;
    visualFacts?: string;
    /** 与该节点相关的连线总数，便于识别孤立参考图 */
    linkCount?: number;
    /** 无连线的 input-image/preview，Agent 可用 cleanup_orphan_nodes 清理 */
    isOrphanRef?: boolean;
    projectAssetRole?: string;
    projectVersionGroup?: string;
    isSelected?: boolean;
    isInViewport?: boolean;
    incomingCount?: number;
    outgoingCount?: number;
    textPreview?: string;
    outputPreview?: string;
    model?: string;
    ratio?: string;
    aspectRatio?: string;
    resolution?: string;
    duration?: number;
  }>;
  connections: Array<{
    id: string;
    from: string;
    to: string;
    inputType?: Connection['inputType'];
    referenceRole?: Connection['referenceRole'];
  }>;
  visibleModels: Array<{
    id: string;
    type: ApiConfig['type'];
    provider: string;
    modelName: string;
    channel?: string;
    channelLabel?: string;
    endpointId?: string;
    imageCapabilities?: ReturnType<typeof canvasAgentModelCapabilities>;
  }>;
  availableWorkflows: Array<{
    id: string;
    nameZh: string;
    summary: string;
  }>;
  /** 仅包含生成任务安全状态，不包含提示词、密钥或输出 URL */
  generationTasks?: Array<{
    nodeId: string;
    mediaType: 'image' | 'video' | '3d';
    status: 'idle' | 'running' | 'completed' | 'error';
    errorSummary?: string;
  }>;
  /** 由宿主选择性提供的最近画布变更安全摘要 */
  recentChanges?: Array<{
    id: string;
    type: string;
    nodeId?: string;
    summary: string;
    at?: number;
    revision?: number;
  }>;
  /** 从项目实际节点、连线和命名推导的阶段、规则与资产血缘；项目重开后可重新计算。 */
  projectIntelligence: CanvasProjectIntelligence;
};

export function buildSafeCanvasAgentStateSnapshot(input: {
  projectId?: string | null;
  projectName: string;
  view: { x: number; y: number; zoom: number };
  canvasSize?: { width: number; height: number };
  selectedNodeId: string | null;
  selectedNodeIds: Set<string> | string[];
  nodes: CanvasNode[];
  connections: Connection[];
  visibleApiConfigs: ApiConfig[];
  capabilities?: CanvasAgentCapabilities;
  stateVersion?: number;
  recentChanges?: Array<{
    id?: string;
    type?: string;
    nodeId?: string;
    summary?: string;
    at?: number;
    revision?: number;
  }>;
}): SafeCanvasAgentState {
  const selectedNodeIds = Array.isArray(input.selectedNodeIds)
    ? input.selectedNodeIds
    : [...input.selectedNodeIds];

  const zoom = Number.isFinite(input.view.zoom) && input.view.zoom > 0 ? input.view.zoom : 1;
  const canvasW = input.canvasSize?.width ?? 1200;
  const canvasH = input.canvasSize?.height ?? 800;
  const centerX = Math.round((canvasW / 2 - input.view.x) / zoom);
  const centerY = Math.round((canvasH / 2 - input.view.y) / zoom);
  const halfViewportW = canvasW / zoom / 2;
  const halfViewportH = canvasH / zoom / 2;
  const selectedSet = new Set(selectedNodeIds);
  const updatedAt = Date.now();
  const stateVersion =
    Number.isFinite(input.stateVersion) && Number(input.stateVersion) >= 0
      ? Math.floor(Number(input.stateVersion))
      : updatedAt;
  const generationTasks: NonNullable<SafeCanvasAgentState['generationTasks']> = input.nodes
    .filter((node) => node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'gen-3d')
    .map((node) => {
      const hasOutput = node.type === 'gen-3d' ? hasCanvasGenerationOutput(node) : Boolean(
        String(node.content || '').trim() ||
          (Array.isArray(node.previewMjImages) && node.previewMjImages.length > 0) ||
          (Array.isArray(node.previewMjVideos) && node.previewMjVideos.length > 0),
      );
      const errorSummary = summarizeError(node.errorMsg);
      return {
        nodeId: node.id,
        mediaType: node.type === 'gen-3d' ? '3d' : node.type === 'gen-video' ? 'video' : 'image',
        status: errorSummary
          ? 'error'
          : node.isGenerating
            ? 'running'
            : hasOutput
              ? 'completed'
              : 'idle',
        errorSummary,
      };
    });
  const recentChanges: NonNullable<SafeCanvasAgentState['recentChanges']> = (input.recentChanges ?? [])
    .slice(-20)
    .map((change, index) => ({
      id: String(change.id || `change-${stateVersion}-${index}`),
      type: String(change.type || 'unknown').slice(0, 48),
      nodeId: change.nodeId ? String(change.nodeId).slice(0, 128) : undefined,
      summary: String(change.summary || '').trim().slice(0, 200),
      at: Number.isFinite(change.at) ? Number(change.at) : undefined,
      revision: Number.isFinite(change.revision) ? Number(change.revision) : undefined,
    }))
    .filter((change) => change.summary);
  const incomingCounts = new Map<string, number>();
  const outgoingCounts = new Map<string, number>();
  for (const connection of input.connections) {
    incomingCounts.set(connection.to, (incomingCounts.get(connection.to) ?? 0) + 1);
    outgoingCounts.set(connection.from, (outgoingCounts.get(connection.from) ?? 0) + 1);
  }

  return {
    ok: true,
    version: 1,
    projectId: input.projectId ? String(input.projectId) : null,
    stateVersion,
    updatedAt,
    projectName: input.projectName.trim() || '未命名项目',
    view: { zoom, centerX, centerY },
    selectedNodeId: input.selectedNodeId,
    selectedNodeIds,
    nodes: input.nodes.map((node) => {
      const settings = (node.settings || {}) as Record<string, unknown>;
      const revisionOf = settings._agentRevisionOf as Partial<CanvasAgentImageRevision> | undefined;
      const platformGroup = String(settings.platformGroup || '').trim();
      const model = String(settings.model || '').trim();
      const ratio = String(settings.ratio || '').trim();
      const resolution = String(settings.resolution || '').trim();
      const durationRaw = Number(settings.duration);
      const threeD = node.type === 'gen-3d' ? readThreeDSettings(settings) : undefined;
      const isGenNode = node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'gen-3d';
      const supportsPlatformGroup = isGenNode || node.type === 'text-node';
      const promptRaw = String(node.prompt || '').trim();
      const promptPreview =
        isGenNode && promptRaw
          ? promptRaw.length <= 360
            ? promptRaw
            : `${promptRaw.slice(0, 360)}…`
          : undefined;
      const isReferenceNode = node.type === 'input-image' || node.type === 'preview';
      const referenceFp = isReferenceNode ? extractInputImageAssetFingerprint(node) : null;
      const projectAssetRole = String(node.projectAssetRole || settings.projectAssetRole || '').trim();
      const projectVersionGroup = String(node.projectVersionGroup || settings.projectVersionGroup || '').trim();
      const hasOutput = threeD ? hasCanvasGenerationOutput(node) :
        isGenNode &&
        Boolean(
          String(node.content || '').trim() ||
            (Array.isArray(node.previewMjImages) && node.previewMjImages.length > 0) ||
            (Array.isArray(node.previewMjVideos) && node.previewMjVideos.length > 0) ||
            (Array.isArray(settings.generatedImages) && settings.generatedImages.length > 0),
        );
      const hasMedia =
        isReferenceNode &&
        Boolean(
          referenceFp?.assetId ||
            referenceFp?.ossUrl ||
            (typeof node.content === 'string' &&
              node.content.trim() &&
              (node.content.startsWith('blob:') ||
                node.content.startsWith('data:') ||
                isOssPublicHttpUrl(node.content))),
        );
      const incomingCount = incomingCounts.get(node.id) ?? 0;
      const outgoingCount = outgoingCounts.get(node.id) ?? 0;
      const linkCount = incomingCount + outgoingCount;
      const orphanRef = isReferenceNode && !node.isGenerating && linkCount === 0;
      const isSelected = selectedSet.has(node.id) || input.selectedNodeId === node.id;
      const isInViewport =
        node.x + (node.width ?? 0) >= centerX - halfViewportW &&
        node.x <= centerX + halfViewportW &&
        node.y + (node.height ?? 0) >= centerY - halfViewportH &&
        node.y <= centerY + halfViewportH;
      const textPreview =
        node.type === 'text-node'
          ? summarizePublicText(settings.text ?? node.prompt)
          : node.type === 'custom-agent'
            ? summarizePublicText(node.prompt)
            : node.type === 'shot-breakdown'
              ? summarizePublicText(
                  (() => {
                    const result = readShotBreakdownResult(settings);
                    return result ? shotBreakdownResultToMarkdown(result) : '';
                  })(),
                  1200,
                )
              : node.type === 'script-parse'
                ? summarizePublicText(
                    (() => {
                      const result = readScriptParseResult(settings);
                      return result ? scriptParseResultToMarkdown(result) : '';
                    })(),
                    1200,
                  )
                : undefined;
      const outputPreview =
        node.type === 'custom-agent' ? summarizePublicText(settings.outputContent) : undefined;
      return {
        id: node.id,
        type: node.type,
        nodeName: typeof node.nodeName === 'string' ? node.nodeName : undefined,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        isGenerating: node.isGenerating === true ? true : undefined,
        errorMsg: summarizeError(node.errorMsg),
        platformGroup:
          supportsPlatformGroup && platformGroup ? platformGroup : undefined,
        promptPreview,
        hasOutput: hasOutput || undefined,
        ...(threeD && { threeDMaterial: threeD.material, threeDFaceCount: threeD.faceCount, threeDInputImageType: threeD.inputImageType, threeDOutputType: threeD.outputType }),
        hasMedia: hasMedia || undefined,
        referenceAssetId: referenceFp?.assetId || undefined,
        generationReferences: Array.isArray(node.settings?._agentReferenceBindings)
          ? node.settings._agentReferenceBindings as Array<{ nodeId: string; role: string; refId?: string }> : undefined,
        design: normalizeCanvasAgentImageDesign(settings._agentDesign),
        revisionOf: typeof revisionOf?.nodeId === 'string' && typeof revisionOf.imageRevision === 'string'
          ? { nodeId: revisionOf.nodeId.slice(0, 128), imageRevision: revisionOf.imageRevision.slice(0, 128) } : undefined,
        imageRevision: canvasAgentImageRevision(node),
        visualFacts: readCanvasAgentVisualFacts(node),
        linkCount: linkCount > 0 ? linkCount : undefined,
        isOrphanRef: orphanRef || undefined,
        projectAssetRole: projectAssetRole || undefined,
        projectVersionGroup: projectVersionGroup || undefined,
        isSelected: isSelected || undefined,
        isInViewport: isInViewport || undefined,
        incomingCount: incomingCount || undefined,
        outgoingCount: outgoingCount || undefined,
        textPreview,
        outputPreview,
        model: model || undefined,
        ratio: ratio || undefined,
        aspectRatio: isGptImage2OfficialSizeUiModel(model)
          ? (String(settings.gptImage2Resolution).toLowerCase() === 'auto' ? 'Auto' : String(settings.gptImage2AspectRatio || ratio) || undefined)
          : ratio || undefined,
        resolution: resolution || undefined,
        duration: Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : undefined,
      };
    }),
    connections: input.connections.map((conn) => ({
      id: conn.id,
      from: conn.from,
      to: conn.to,
      inputType: conn.inputType,
      referenceRole: conn.referenceRole,
    })),
    visibleModels: buildCanvasAgentVisibleModels(input.visibleApiConfigs),
    availableWorkflows: (input.capabilities?.workflows ?? []).map((wf) => ({
      id: wf.id,
      nameZh: wf.name,
      summary: wf.summary,
    })),
    generationTasks,
    recentChanges,
    projectIntelligence: deriveCanvasProjectIntelligence({
      projectId: input.projectId,
      projectName: input.projectName,
      nodes: input.nodes,
      connections: input.connections,
    }),
  };
}

/** 无 token 时返回的极简 state */
export function buildMinimalCanvasAgentState(): {
  ok: true;
  version: 1;
  authRequired: true;
  nodeCount: number;
  connectionCount: number;
} {
  return {
    ok: true,
    version: 1,
    authRequired: true,
    nodeCount: 0,
    connectionCount: 0,
  };
}

/** 本地桥接写操作白名单（与 Rust extension_bridge 一致） */
export const LOCAL_BRIDGE_ALLOWED_ACTIONS = new Set([
  'create_node',
  'update_node',
  'connect_nodes',
  'connect_multi_refs',
  'select_node',
  'run_generation',
  'delete_node',
  'cleanup_orphan_nodes',
  'arrange_nodes',
  'rename_project',
  'batch_actions',
  'gen_image',
  'write_text',
  'create_image_series',
  'undo',
  'redo',
  'director_create',
  'director_get_scene',
  'director_edit_scene',
  'director_capture',
]);

export function isLocalBridgeAllowedAction(action: string): boolean {
  return LOCAL_BRIDGE_ALLOWED_ACTIONS.has(String(action || '').trim());
}

export function stateContainsSensitiveFields(jsonText: string): boolean {
  try {
    const parsed = JSON.parse(jsonText) as unknown;
    return walkSensitiveKeys(parsed);
  } catch {
    return false;
  }
}

const STATE_FORBIDDEN_KEYS = new Set([
  'settings',
  'apikey',
  'api_key',
  'password',
  'accesskey',
  'access_key',
  'secret',
  'hidden',
  'env',
  'prompt',
]);

function walkSensitiveKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || value == null) return false;
  if (Array.isArray(value)) {
    return value.some((item) => walkSensitiveKeys(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.trim().toLowerCase();
      if (STATE_FORBIDDEN_KEYS.has(normalized)) return true;
      if (normalized === 'token' && typeof val === 'string' && val.length > 8) return true;
      if (walkSensitiveKeys(val, depth + 1)) return true;
    }
  }
  return false;
}

export function capabilitiesResponseLooksSafe(json: unknown): boolean {
  if (!json || typeof json !== 'object') return false;
  const obj = json as Record<string, unknown>;
  if (obj.ok !== true) return false;
  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0) return false;
  const text = JSON.stringify(json);
  const forbidden = [
    /\bfilePath\b/i,
    /\bsrc\/components\b/i,
    /"settings"\s*:\s*\{/,
    /"apiKey"/i,
    /"password"/i,
    /"accessKey"/i,
    /"\.env"/,
    /\bhiddenModels"\s*:\s*true/,
  ];
  return !forbidden.some((p) => p.test(text));
}
