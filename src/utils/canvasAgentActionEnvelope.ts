/**
 * Codex 本地桥接：POST /action 请求体 envelope 与 create_image_series 标准模板
 */
import { PLATFORM_GROUP_MODEL_KEY } from './platformGroupTokens';

export type CanvasAgentActionEnvelopeGuide = {
  requiredShape: {
    action: string;
    payload: Record<string, unknown>;
    requestId?: string;
  };
  rules: string[];
  forbiddenPatterns: string[];
  nodeReplGuidance: string[];
  createImageSeries: {
    whenToUse: string;
    successResponse: { ok: true; count: number; nodeIds: string[] };
    failureHint: string;
    template: Record<string, unknown>;
  };
};

export function resolveCanvasAgentActionPayload(
  message: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const nested =
    message?.payload && typeof message.payload === 'object' && !Array.isArray(message.payload)
      ? { ...(message.payload as Record<string, unknown>) }
      : {};
  const top: Record<string, unknown> = { ...(message || {}) };
  delete top.action;
  delete top.requestId;
  delete top.payload;
  return { ...top, ...nested };
}

function readPayloadSettings(payload: Record<string, unknown>): Record<string, unknown> {
  return payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
    ? (payload.settings as Record<string, unknown>)
    : {};
}

/** 从 Agent payload 解析应写入节点 prompt 的文本（兼容 prompt / text / settings.text / content） */
export function resolveCanvasAgentNodePrompt(
  payload: Record<string, unknown>,
): string | undefined {
  const direct = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
  if (direct) return direct;
  const topText = typeof payload.text === 'string' ? payload.text.trim() : '';
  if (topText) return topText;
  const settings = readPayloadSettings(payload);
  const fromSettings = typeof settings.text === 'string' ? settings.text.trim() : '';
  if (fromSettings) return fromSettings;
  const content = typeof payload.content === 'string' ? payload.content.trim() : '';
  if (content) return content;
  return undefined;
}

/** 从 Agent payload 解析应写入 text-node 的 content（兼容 content / settings.text / prompt） */
export function resolveCanvasAgentNodeText(
  payload: Record<string, unknown>,
  nodeType?: string,
): string | undefined {
  const direct = typeof payload.content === 'string' ? payload.content.trim() : '';
  if (direct) return direct;
  // Generation prompts are inputs, never generated media content.
  if (nodeType === 'gen-image' || nodeType === 'gen-video' || nodeType === 'gen-3d') return undefined;
  const settings = readPayloadSettings(payload);
  const fromSettings = typeof settings.text === 'string' ? settings.text.trim() : '';
  if (fromSettings) return fromSettings;
  const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
  if (prompt) return prompt;
  return undefined;
}

export function buildCanvasAgentActionEnvelopeGuide(): CanvasAgentActionEnvelopeGuide {
  return {
    requiredShape: {
      action: 'create_image_series',
      payload: {
        referenceNodeId: '<input-image-node-id-from-state>',
        model: 'nano-banana',
        ratio: '16:9',
        resolution: '1K',
        platformGroup: PLATFORM_GROUP_MODEL_KEY,
        prompts: [
          { prompt: '…', nodeName: '生成图 1' },
          { prompt: '…', nodeName: '生成图 2' },
        ],
      },
    },
    rules: [
      'POST /action 请求体必须是 { "action":"…", "payload":{…} }；业务字段放在 payload 内，禁止 referenceNodeId/prompts 与 action 同级平铺。',
      '已从 GET /state 定位参考图 nodeId 后，直接一次 create_image_series；不要先 GET workflows、不要分多步 Node REPL 试探。',
      'create_image_series 成功时响应含 count>0 与 nodeIds[]；若 ok:true 但 count=0，说明 payload 未包裹或 prompts 为空，用完整 envelope 整包重发。',
      '不要用 PowerShell ConvertTo-Json 发中文 prompt；用 curl.exe --data-binary @utf8.json 或 fetch + JSON.stringify。',
    ],
    forbiddenPatterns: [
      '{ "action":"create_image_series", "referenceNodeId":"…", "prompts":[…] }',
      '在同一 Node REPL 片段重复声明 body/res/response 导致变量名冲突',
      'count=0 后继续读 workflows 而不是修正 payload 包裹',
    ],
    nodeReplGuidance: [
      '禁止在同一 Node REPL 里连续多次 POST 并复用 body、res、data 等变量名；每次请求用独立 IIFE 或改用 curl.exe --data-binary @file.json。',
      '推荐：把完整 JSON 写入 utf8.json 后 curl.exe -X POST …/action -H "Authorization: Bearer …" --data-binary @utf8.json。',
    ],
    createImageSeries: {
      whenToUse:
        '同一 referenceNodeId + 多张不同 prompt 的图生图；参考图已在 /state 中定位（input-image 节点 nodeName/id）后立即提交，无需再 connect/run 循环。',
      successResponse: { ok: true, count: 3, nodeIds: ['…', '…', '…'] },
      failureHint:
        'ok 且 count=0 → payload 字段不在 payload 对象内，或 prompts 不是数组；修正后一次重发，不要局部修变量。',
      template: {
        action: 'create_image_series',
        payload: {
          referenceNodeId: '<input-image-node-id>',
          model: '<visibleModels.modelName>',
          ratio: '16:9',
          resolution: '1K',
          platformGroup: PLATFORM_GROUP_MODEL_KEY,
          prompts: [
            { prompt: 'prompt for shot 1', nodeName: '生成图 1' },
            { prompt: 'prompt for shot 2', nodeName: '生成图 2' },
            { prompt: 'prompt for shot 3', nodeName: '生成图 3' },
          ],
        },
      },
    },
  };
}
