/**
 * tuai canvas built-in capabilities (bundled with the app, no external MD).
 * Source of truth: ./builtin-canvas-agent-capabilities.json
 */
import builtinCapabilities from './builtin-canvas-agent-capabilities.json';
import type { CanvasAgentPlatformGroupsCapability } from '../utils/canvasAgentPlatformGroups';
import {
  buildCanvasAgentActionEnvelopeGuide,
  type CanvasAgentActionEnvelopeGuide,
} from '../utils/canvasAgentActionEnvelope';
import {
  CANVAS_AGENT_ACTION_URL,
  CANVAS_AGENT_BASE_URL,
  CANVAS_AGENT_CAPABILITIES_URL,
  CANVAS_AGENT_CONNECT_URL,
  CANVAS_AGENT_HEALTH_URL,
  CANVAS_AGENT_STATE_URL,
} from './extensionBridge';

export const CANVAS_AGENT_BRIDGE_VERSION = 2;
export const CANVAS_AGENT_APP_NAME = 'tuai';
export const CANVAS_AGENT_CAPABILITIES_VERSION = '1.2';

export type BuiltinNodeCapability = {
  type: string;
  label: string;
  purpose: string;
  canCreate: boolean;
  canUpdate: boolean;
  publicParams: string[];
  uiControls?: Array<{
    id: string;
    label: string;
    publicParam: string;
    settingsKey: string | null;
    summary: string;
  }>;
};

export type BuiltinConnectionCapability = {
  from: string;
  to: string;
  purpose: string;
};

export type BuiltinConnectionRule = {
  to: string;
  allowedFrom: string[];
  maxIncoming?: number;
  referenceFrom?: string[];
  maxReferenceIncoming?: number;
  summary: string;
};

export type BuiltinWorkflowCapability = {
  id: string;
  name: string;
  summary: string;
  steps: string[];
  requiresUserConfirmationBeforeRun: boolean;
};

export type BuiltinGenerationModeCapability = {
  id: string;
  name: string;
  summary: string;
  nodes: string[];
  actions: string[];
};

export type BuiltinCanvasBehaviorCapability = {
  id: string;
  name: string;
  summary: string;
};

export type BuiltinBatchExecutionCapability = {
  supportsBatchCreateNodes: boolean;
  supportsBatchRunByRepeatedAction: boolean;
  supportsMultiReferencePerGenerationNode: boolean;
  recommendedLayout: string;
  safeLoopGuidance: string[];
};

export type BuiltinAgentConnectPolicy = {
  audience: 'agent';
  successReply: string;
  failureReplyPrefix: string;
  connectPath?: string;
  connectRequired?: boolean;
  instructionFormat?: {
    lineCount: number;
    lines: string[];
    strict: boolean;
  };
  rules: string[];
};

export type BuiltinAgentTransportPolicy = {
  audience: 'agent';
  mode: 'localBridgeOnly';
  forbiddenTools: string[];
  rules: string[];
  promptFields: Record<string, string>;
  encoding: {
    charset: string;
    contentType: string;
    rejectPattern: string;
  };
  baseUrl?: string;
  actionUrl?: string;
  stateUrl?: string;
  connectUrl?: string;
  healthUrl?: string;
  capabilitiesUrl?: string;
};

export type BuiltinSecurityCapability = {
  codebaseAccess: false;
  fullProjectJson: false;
  nonPublicModels: false;
  secrets: false;
  notes: string;
};

export type CanvasAgentCapabilities = {
  ok: true;
  version: string;
  updatedAt?: number;
  nodes: BuiltinNodeCapability[];
  connections: BuiltinConnectionCapability[];
  connectionRules?: BuiltinConnectionRule[];
  actions: string[];
  generationModes?: BuiltinGenerationModeCapability[];
  canvasBehaviors?: BuiltinCanvasBehaviorCapability[];
  batchExecution?: BuiltinBatchExecutionCapability;
  workflows: BuiltinWorkflowCapability[];
  /** 平台分组 Key 列表（qdm-*），供 Codex 切换 settings.platformGroup */
  platformGroups?: CanvasAgentPlatformGroupsCapability;
  /** POST /action envelope 与 create_image_series 标准模板 */
  actionEnvelope?: CanvasAgentActionEnvelopeGuide;
  /** GET /capabilities 内置：连接确认时面向用户的回复策略（勿写入复制说明） */
  agentConnectPolicy?: BuiltinAgentConnectPolicy;
  /** GET /capabilities 内置：仅本地桥接、UTF-8 与 action URL（勿写入复制说明） */
  agentTransportPolicy?: BuiltinAgentTransportPolicy;
  /** 仅内置文档用，不 POST 到 /capabilities */
  security?: BuiltinSecurityCapability;
};

const BUILTIN = builtinCapabilities as unknown as CanvasAgentCapabilities;

/** Codex 鍙?create_node 鐨勮妭鐐?type 鐧藉悕鍗?*/
export const CODEX_CREATABLE_NODE_TYPES = new Set(
  BUILTIN.nodes.filter((n) => n.canCreate).map((n) => n.type),
);

/** update_node / create_node 鍏佽鐨?settings 鍏紑閿?*/
export const CODEX_PUBLIC_SETTINGS_KEYS = new Set([
  'model',
  'ratio',
  'resolution',
  'duration',
  'batchCount',
  'batchSize',
  'chatModel',
  'text',
  'useOss',
  'ossUploadEnabled',
  'isAsync',
  'run',
  'seedanceVolcIsUploadAsset',
  'seedanceVolcGenerateAudio',
  'seedanceGenerateAudio',
  'mediaType',
  'platformGroup',
  // GPT Image 2 / GPT Image 2 -All / Fal：清晰度、比例、画质、背景、输出格式等
  // 节点 settings 公钥（模型被 system prompt 指引写 gptImage2Resolution 等，须放行）
  'gptImage2Resolution',
  'gptImage2AspectRatio',
  'gptImage2CustomSize',
  'gptImageQuality',
  'gptImageModeration',
  'gptImageBackground',
  'background',
  'seedreamBackground',
  'gptImageOutputFormat',
  'geminiImageFormat',
  'reasoningEffort',
  'falSyncMode',
  'virtualTryOnNumImages',
  'virtualTryOnAspectRatio',
  'virtualTryOnSeed',
  'virtualTryOnMode',
  'threeDOutputType',
  'threeDMaterial',
  'threeDFaceCount',
  'threeDInputImageType',
  'threeDNodeRole',
  'isPano',
  'idV2vMode',
  'idV2vResolution',
  'idV2vNumFrames',
  'idV2vSegmentationPrompt',
  'scale',
  'imageEnhanceProvider',
  'jimengUpscaleResolution',
  'superResMode',
  'voiceId',
  'emotion',
  'speechSpeed',
  'speechVol',
  'speechPitch',
  'klingMotionControlMode',
  'klingMotionControlCharacterOrientation',
  'klingVideoKeepSound',
  // ============================================================
  // 其它模型公开生成参数（settings 公钥，供 Agent 配置任意绘画/视频/语音/音乐模型）
  // 原则：只放「生成参数」，不放密钥（密钥由 FORBIDDEN_KEY_RE 单独拦截）
  // ============================================================
  // GPT Image 1.5/2.x · Grok · Midjourney · Nano Banana(Fal) · 通用图片
  'gptImageInputFidelity',
  'grokImageQuality',
  'mjVersion',
  'mjMode',
  'mjMotion',
  'mjOrefUrl',
  'mjSrefUrl',
  'falSafetyTolerance',
  'falEnableWebSearch',
  'negativePrompt',
  'seed',
  'imageCount',
  'maxImages',
  'useAsyncMode',
  'imageAsyncMode',
  'enableInterleave',
  'useStream',
  'referenceImages',
  'inputImageOrder',
  'multiAngle',
  'lighting',
  'cinemaConfig',
  'movementConfig',
  // 视频：Seedance(火山/Pro) · 万相 · Kling · Veo/Sora
  'seedanceVolcMcpWebSearch',
  'seedanceVolcNsfw',
  'seedanceVolcCameraFixed',
  'seedanceOutputFormat',
  'seedanceBitrateMode',
  'seedanceMaterials',
  'wan27ThinkingMode',
  'textNodeReasoningEffort',
  'agentReasoningEffort',
  'videoAnalyzeReasoningEffort',
  'promptExtend',
  'wan30Prime',
  'enableThinking',
  'wan26MultiShot',
  'wan26AudioConfig',
  'wan26Resolution',
  'klingV3Sound',
  'klingV26Sound',
  'klingNative4kWorkflowMode',
  'klingNative4kSound',
  'klingNative4kKeepAudio',
  'happyHorseWorkflowMode',
  'klingV4FalWorkflowMode',
  'happyHorseAudioSetting',
  'viduQ3MixAudio',
  'viduQ3FalAudio',
  'viduQ4FalAudio',
  'flux3WorkflowMode',
  'flux3GenerateAudio',
  'klingV25Resolution',
  'klingV26Resolution',
  'klingV3MultiShot',
  'klingV3ShotType',
  'klingV3MultiPrompt',
  'klingSubjects',
  'klingImages',
  'klingVideoUrl',
  'klingVideoReferType',
  'klingVideoSegment',
  'klingMotionControlMode',
  'klingMotionControlCharacterOrientation',
  'klingMotionControlWatermarkEnabled',
  'klingVideoKeepSound',
  'veoFramesMode',
  'veoGenerateAudio',
  'isHD',
  'characterId',
  // 语音合成 / 音色复刻
  'voiceId',
  'speechTaskMode',
  'speechSpeed',
  'speechVol',
  'speechPitch',
  'emotion',
  'languageBoost',
  'qwenTtsLanguage',
  'audioSampleRate',
  'audioBitrate',
  'audioFormat',
  'audioChannel',
  'speechCloneVoiceId',
  'speechCloneSourceData',
  'speechCloneSourceUrl',
  'speechCloneSourceAssetId',
  'speechCloneFileId',
  'seedAudioFormat',
  'seedAudioSampleRate',
  'seedAudioSpeechRate',
  'seedAudioLoudnessRate',
  'seedAudioPitchRate',
  // 音乐生成
  'mode',
  'lyrics',
  'instrumentalDescription',
  'tags',
  'title',
  'continueClipId',
  'clipId',
  'continueAt',
  'isInstrumental',
  'refAudioUsage',
  'continueAudioPublicUrl',
  'coverUploadUrl',
  'audioUrl',
  'audioDescription',
  // Project asset metadata is accepted in settings for backward-compatible
  // Agent payloads; App.tsx mirrors these values onto the node fields.
  'projectAssetRole',
  'projectVersionGroup',
  'projectAssetNote',
  'disableThumbnailCreationOnImport',
  '_assetId',
  '_contentAssetId',
  '_localCacheAssetId',
  '_blobUrl',
  '_codexSourceUrl',
]);

export const LOCAL_BRIDGE_ACTION_WHITELIST = [...BUILTIN.actions];

export function getCanvasAgentConnectionRule(toType: string): BuiltinConnectionRule | undefined {
  return BUILTIN.connectionRules?.find((rule) => rule.to === toType);
}

export function isCanvasAgentConnectionAllowed(fromType: string, toType: string): boolean {
  const rule = getCanvasAgentConnectionRule(toType);
  if (rule) return rule.allowedFrom.includes(fromType);
  return BUILTIN.connections.some((connection) => connection.from === fromType && connection.to === toType);
}

/** 返回内置能力说明（POST 到本地桥供 GET /capabilities 使用） */
export function buildCanvasAgentCapabilities(options?: {
  platformGroups?: CanvasAgentPlatformGroupsCapability;
}): CanvasAgentCapabilities {
  return {
    ...BUILTIN,
    ok: true,
    version: CANVAS_AGENT_CAPABILITIES_VERSION,
    updatedAt: Date.now(),
    platformGroups: options?.platformGroups,
    actionEnvelope: buildCanvasAgentActionEnvelopeGuide(),
    nodes: BUILTIN.nodes.map((n) => ({
      ...n,
      publicParams: [...n.publicParams],
      uiControls: n.uiControls?.map((control) => ({ ...control })),
    })),
    connections: BUILTIN.connections.map((c) => ({ ...c })),
    connectionRules: (BUILTIN.connectionRules ?? []).map((rule) => ({
      ...rule,
      allowedFrom: [...rule.allowedFrom],
      referenceFrom: rule.referenceFrom ? [...rule.referenceFrom] : undefined,
    })),
    actions: [...BUILTIN.actions],
    generationModes: (BUILTIN.generationModes ?? []).map((mode) => ({
      ...mode,
      nodes: [...mode.nodes],
      actions: [...mode.actions],
    })),
    canvasBehaviors: (BUILTIN.canvasBehaviors ?? []).map((behavior) => ({ ...behavior })),
    batchExecution: BUILTIN.batchExecution
      ? {
          ...BUILTIN.batchExecution,
          safeLoopGuidance: [...BUILTIN.batchExecution.safeLoopGuidance],
        }
      : undefined,
    workflows: BUILTIN.workflows.map((w) => ({
      ...w,
      steps: [...w.steps],
    })),
    agentConnectPolicy: BUILTIN.agentConnectPolicy
      ? {
          ...BUILTIN.agentConnectPolicy,
          connectPath: BUILTIN.agentConnectPolicy.connectPath ?? '/agent/connect',
          connectRequired: BUILTIN.agentConnectPolicy.connectRequired ?? true,
          rules: [...BUILTIN.agentConnectPolicy.rules],
          instructionFormat: BUILTIN.agentConnectPolicy.instructionFormat
            ? {
                ...BUILTIN.agentConnectPolicy.instructionFormat,
                lines: [...BUILTIN.agentConnectPolicy.instructionFormat.lines],
              }
            : undefined,
        }
      : undefined,
    agentTransportPolicy: {
      ...(BUILTIN.agentTransportPolicy ?? {
        audience: 'agent',
        mode: 'localBridgeOnly',
        forbiddenTools: [],
        rules: [],
        promptFields: {},
        encoding: {
          charset: 'utf-8',
          contentType: 'application/json; charset=utf-8',
          rejectPattern: '',
        },
      }),
      baseUrl: CANVAS_AGENT_BASE_URL,
      actionUrl: CANVAS_AGENT_ACTION_URL,
      connectUrl: CANVAS_AGENT_CONNECT_URL,
      stateUrl: CANVAS_AGENT_STATE_URL,
      healthUrl: CANVAS_AGENT_HEALTH_URL,
      capabilitiesUrl: CANVAS_AGENT_CAPABILITIES_URL,
    },
  };
}
