/**
 * Codex 本地桥接 action 参数校验（前端二次校验，Rust 桥已做首层拦截）
 */
import {
  CODEX_CREATABLE_NODE_TYPES,
  CODEX_PUBLIC_SETTINGS_KEYS,
  getCanvasAgentConnectionRule,
  isCanvasAgentConnectionAllowed,
} from '../config/canvasAgentCapabilities';
import type { CanvasAgentPlatformGroupsCapability } from './canvasAgentPlatformGroups';
import { isAllowedPlatformGroupValue } from './canvasAgentPlatformGroups';
import { resolveCanvasAgentActionPayload } from './canvasAgentActionEnvelope';
import { isLocalBridgeAllowedAction } from './canvasAgentBridgeState';
import { findAgentNodeIdByName } from './canvasAgentNodeIdResolve';
import type { Connection } from '../types';
import { readCanvasAgentImageReferences, compileCanvasAgentImagePrompt } from './canvasAgentImageRequest';
import { readCanvasAgentImageRevision } from './canvasAgentImageDesign';

export { resolveCanvasAgentActionPayload } from './canvasAgentActionEnvelope';

const FORBIDDEN_KEY_RE =
  /^(aireadable|aiwritable|hidden|token|apikey|api_key|password|secret|accesskey|access_key|env|\.env)$/i;

const RUNNABLE_NODE_TYPES = new Set([
  'gen-image',
  'gen-video',
  'gen-3d',
  'custom-agent',
  'video-analyze',
  'gen-music',
  'gen-speech',
  'motion-control',
  'jimeng-super-resolution',
  'fal-rembg',
  'virtual-try-on',
  'video-relight',
  'topaz-upscale',
]);

function walkForbiddenKeys(value: unknown, depth = 0): string | null {
  if (depth > 6 || value == null) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = walkForbiddenKeys(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEY_RE.test(key.trim())) {
        return key;
      }
      const hit = walkForbiddenKeys(val, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** PowerShell 等非 UTF-8 通道发送中文时常见整段 ???? */
export function textLooksEncodingCorrupted(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 6) return false;
  const chars = [...trimmed];
  const questionMarks = chars.filter((c) => c === '?').length;
  if (questionMarks === 0) return false;
  const meaningful = chars.filter((c) => {
    if (c === '?' || c === ',' || c === ' ' || c === ':' || c === ';') return false;
    return c.trim().length > 0;
  }).length;
  return questionMarks * 2 >= chars.length && meaningful <= Math.max(2, chars.length / 8);
}

function collectPromptFields(payload: Record<string, unknown>): string[] {
  const texts: string[] = [];
  if (typeof payload.prompt === 'string') texts.push(payload.prompt);
  const settings = asRecord(payload.settings);
  if (typeof settings.text === 'string') texts.push(settings.text);
  return texts;
}

function validatePromptEncoding(payload: Record<string, unknown>): AgentActionValidationResult {
  for (const text of collectPromptFields(payload)) {
    if (textLooksEncodingCorrupted(text)) {
      return {
        ok: false,
        error:
          'prompt encoding corrupted (????); resend POST as UTF-8 JSON via curl.exe --data-binary @file.json or fetch+JSON.stringify, not PowerShell ConvertTo-Json',
      };
    }
  }
  return { ok: true };
}

export type AgentActionValidationResult =
  | { ok: true }
  | { ok: false; error: string };

const MAX_BATCH_AGENT_ACTIONS = 32;
const MAX_IMAGE_SERIES_ITEMS = 24;
const ALLOWED_REFERENCE_ROLES = new Set([
  'primary',
  'character',
  'pet',
  'scene',
  'style',
  'supplementary',
]);

function isExistingReferenceRoleAnnotation(
  action: 'connect_nodes' | 'connect_multi_refs',
  payload: Record<string, unknown>,
  connections: Connection[] = [],
): boolean {
  if (!ALLOWED_REFERENCE_ROLES.has(String(payload.referenceRole || '').trim())) return false;
  if (payload.replaceExistingTargets === true || payload.replaceInboundRef === true) return false;
  const inputType = typeof payload.inputType === 'string' ? payload.inputType : undefined;
  const to = String(payload.to || payload.toNodeId || '').trim();
  const fromSource =
    action === 'connect_nodes'
      ? [payload.from || payload.fromNodeId]
      : payload.fromNodes ?? payload.refs ?? payload.from;
  const fromList: unknown[] = Array.isArray(fromSource) ? fromSource : [fromSource];
  const fromNodes = fromList
    .map((value) => String(value || '').trim())
    .filter(Boolean);
  return Boolean(to) && fromNodes.length > 0 && fromNodes.every((from) =>
    connections.some((connection) =>
      connection.from === from && connection.to === to && connection.inputType === inputType,
    ),
  );
}

function validatePlatformGroupFields(
  payload: Record<string, unknown>,
  context?: { platformGroups?: CanvasAgentPlatformGroupsCapability | null },
): AgentActionValidationResult {
  const settings = asRecord(payload.settings);
  for (const value of [payload.platformGroup, settings.platformGroup]) {
    if (value == null || value === '') continue;
    if (typeof value !== 'string') {
      return { ok: false, error: 'platformGroup must be a string' };
    }
    if (!isAllowedPlatformGroupValue(value, context?.platformGroups)) {
      return { ok: false, error: `platformGroup not allowed: ${value}` };
    }
  }
  return { ok: true };
}

export type AgentActionValidationContext = {
  nodeTypesById?: Map<string, string>;
  /** 画布节点列表（含 nodeName），用于 nodeId 存在性校验与按名称解析 */
  nodes?: Array<{ id: string; type: string; nodeName?: string }>;
  incomingFromByNodeId?: Map<string, string[]>;
  connections?: Connection[];
  platformGroups?: CanvasAgentPlatformGroupsCapability | null;
  /** batch_actions 递归子项：子项可能引用同批稍后创建的节点，跳过存在性校验 */
  skipNodeExistenceCheck?: boolean;
};

/**
 * nodeId 存在性校验（防幻觉 id）：id 或 nodeName 能被画布真实节点解析即通过；
 * 无画布上下文（旧调用方/单测）时跳过，避免误伤。
 */
function resolveNodeIdExists(value: string, context?: AgentActionValidationContext): boolean {
  const key = String(value || '').trim();
  if (!key) return true;
  const byId = context?.nodeTypesById;
  const nodes = context?.nodes;
  if (!byId && !nodes) return true;
  if (byId?.has(key)) return true;
  if (nodes?.length && findAgentNodeIdByName(key, nodes, 'any')) return true;
  return false;
}

export function validateCanvasAgentAction(
  action: string,
  body: Record<string, unknown>,
  context?: AgentActionValidationContext,
): AgentActionValidationResult {
  const normalized = String(action || '').trim();
  if (normalized === 'execute_node') return validateCanvasAgentAction('run_generation', body, context);
  if (normalized === 'create_gen_image') {
    return { ok: true };
  }
  if (!isLocalBridgeAllowedAction(normalized)) {
    return { ok: false, error: `action not allowed: ${normalized}` };
  }

  const payload = resolveCanvasAgentActionPayload(body);
  const forbidden = walkForbiddenKeys(payload);
  if (forbidden) {
    return { ok: false, error: `forbidden field: ${forbidden}` };
  }

  switch (normalized) {
    case 'gen_image': {
      if (typeof payload.taskKey !== 'string' || !payload.taskKey.trim() || payload.taskKey.length > 128) {
        return { ok: false, error: 'gen_image requires taskKey (1-128 characters, stable within this run)' };
      }
      try {
        const references = readCanvasAgentImageReferences(payload);
        const revision = readCanvasAgentImageRevision(payload.revisionOf);
        const prompt = compileCanvasAgentImagePrompt(String(payload.prompt || ''), revision ? [{ nodeId: revision.nodeId, use: 'primary' }, ...references] : references);
        if (prompt.length < 8) return { ok: false, error: 'gen_image requires a final image prompt (at least 8 characters)' };
        for (const ref of references) {
          if (!ref.nodeId || context?.skipNodeExistenceCheck) continue;
          const type = context?.nodeTypesById?.get(ref.nodeId) || context?.nodes?.find((node) => node.id === ref.nodeId)?.type;
          if (!type) continue;
          // gen-image 成品按 URL 参考 / revisionOf 使用，不走画布连线白名单。
          if (type === 'gen-image') continue;
          if ((context?.nodes || context?.nodeTypesById) && !isCanvasAgentConnectionAllowed(type, 'gen-image')) {
            return { ok: false, error: `unsupported or missing image reference node: ${ref.nodeId}` };
          }
        }
        return validateCanvasAgentAction('create_node', { payload: { ...payload, type: 'gen-image', prompt } }, context);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    case 'create_image_series': {
      const referenceNodeId = String(
        payload.referenceNodeId || payload.referenceId || payload.from || '',
      ).trim();
      if (!referenceNodeId) {
        return { ok: false, error: 'create_image_series requires referenceNodeId' };
      }
      if (!context?.skipNodeExistenceCheck && !resolveNodeIdExists(referenceNodeId, context)) {
        return {
          ok: false,
          error: `reference node not found on canvas: ${referenceNodeId}; use find_canvas_nodes to get real node ids`,
        };
      }
      const prompts = payload.prompts ?? payload.items ?? payload.variants ?? payload.regions;
      if (!Array.isArray(prompts) || prompts.length === 0) {
        return { ok: false, error: 'create_image_series requires prompts[]' };
      }
      if (prompts.length > MAX_IMAGE_SERIES_ITEMS) {
        return { ok: false, error: `create_image_series max ${MAX_IMAGE_SERIES_ITEMS} prompts` };
      }
      for (let i = 0; i < prompts.length; i++) {
        const item = prompts[i];
        const prompt =
          typeof item === 'string'
            ? item
            : typeof item === 'object' && item != null
              ? String((item as Record<string, unknown>).prompt || (item as Record<string, unknown>).text || '')
              : '';
        if (!prompt.trim()) {
          return { ok: false, error: `create_image_series prompts[${i}] missing prompt` };
        }
        const encodingCheck = validatePromptEncoding({ prompt });
        if (!encodingCheck.ok) return encodingCheck;
      }
      const groupCheck = validatePlatformGroupFields(payload, context);
      if (!groupCheck.ok) return groupCheck;
      return { ok: true };
    }
    case 'batch_actions': {
      const items = payload.actions;
      if (!Array.isArray(items) || items.length === 0) {
        return { ok: false, error: 'batch_actions requires non-empty actions[]' };
      }
      if (items.length > MAX_BATCH_AGENT_ACTIONS) {
        return { ok: false, error: `batch_actions max ${MAX_BATCH_AGENT_ACTIONS} items` };
      }
      let sawCreate = false;
      let validCount = 0;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        // 少拦：非对象子项跳过（heal 阶段应已清洗；此处兜底避免整批失败）
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          continue;
        }
        const row = item as Record<string, unknown>;
        const subAction = String(row.action || '').trim();
        if (!subAction) {
          continue;
        }
        if (subAction === 'batch_actions') {
          return { ok: false, error: `batch_actions[${i}] nested batch forbidden` };
        }
        validCount += 1;
        // 同批 create→run：允许暂时缺 nodeId（逐步执行时回填），避免整批在创建前失败
        if (
          sawCreate &&
          (subAction === 'run_generation' ||
            subAction === 'update_node' ||
            subAction === 'select_node' ||
            subAction === 'delete_node')
        ) {
          const subPayload = resolveCanvasAgentActionPayload(row);
          const nodeId = String(subPayload.nodeId || subPayload.id || '').trim();
          if (!nodeId) {
            continue;
          }
        }
        const subResult = validateCanvasAgentAction(
          subAction,
          row,
          context ? { ...context, skipNodeExistenceCheck: true } : context,
        );
        if (!subResult.ok) {
          return { ok: false, error: `batch_actions[${i}]: ${subResult.error}` };
        }
        if (subAction === 'create_node') sawCreate = true;
      }
      if (validCount === 0) {
        return { ok: false, error: 'batch_actions requires non-empty actions[]' };
      }
      return { ok: true };
    }
    case 'create_node': {
      const type = String(payload.type || 'text-node').trim();
      if (!CODEX_CREATABLE_NODE_TYPES.has(type)) {
        return { ok: false, error: `node type not creatable by Codex: ${type}` };
      }
      const settings = asRecord(payload.settings);
      for (const key of Object.keys(settings)) {
        if (!CODEX_PUBLIC_SETTINGS_KEYS.has(key)) {
          return { ok: false, error: `settings key not allowed on create: ${key}` };
        }
      }
      const encodingCheck = validatePromptEncoding(payload);
      if (!encodingCheck.ok) return encodingCheck;
      const groupCheck = validatePlatformGroupFields(payload, context);
      if (!groupCheck.ok) return groupCheck;
      return { ok: true };
    }
    case 'update_node': {
      const nodeId = String(payload.nodeId || payload.id || '').trim();
      if (!nodeId) return { ok: false, error: 'update_node requires nodeId' };
      if (!context?.skipNodeExistenceCheck && !resolveNodeIdExists(nodeId, context)) {
        return {
          ok: false,
          error: `node not found on canvas: ${nodeId}; use find_canvas_nodes to get real node ids`,
        };
      }
      const settings = asRecord(payload.settings);
      for (const key of Object.keys(settings)) {
        if (!CODEX_PUBLIC_SETTINGS_KEYS.has(key)) {
          return { ok: false, error: `settings key not allowed on update: ${key}` };
        }
      }
      const encodingCheck = validatePromptEncoding(payload);
      if (!encodingCheck.ok) return encodingCheck;
      const groupCheck = validatePlatformGroupFields(payload, context);
      if (!groupCheck.ok) return groupCheck;
      return { ok: true };
    }
    case 'connect_nodes': {
      const from = String(payload.from || payload.fromNodeId || '').trim();
      const to = String(payload.to || payload.toNodeId || '').trim();
      if (!from || !to) return { ok: false, error: 'connect_nodes requires from and to' };
      if (from === to) return { ok: false, error: 'connection not allowed: a node cannot connect to itself' };
      if (!context?.skipNodeExistenceCheck) {
        const missing = [from, to].filter((value) => !resolveNodeIdExists(value, context));
        if (missing.length > 0) {
          return {
            ok: false,
            error: `node not found on canvas: ${missing.join(', ')}; use find_canvas_nodes to get real node ids`,
          };
        }
      }
      const fromType = context?.nodeTypesById?.get(from);
      const toType = context?.nodeTypesById?.get(to);
      const explicitImageDownstream = payload.preserveSource === true && from !== to &&
        fromType === 'gen-image' && toType === 'gen-image';
      if (fromType && toType && !isCanvasAgentConnectionAllowed(fromType, toType) && !explicitImageDownstream) {
        return {
          ok: false,
          error: `connection not allowed by capabilities: ${fromType} → ${toType}`,
        };
      }
      if (isExistingReferenceRoleAnnotation('connect_nodes', payload, context?.connections)) {
        return { ok: true };
      }
      if (toType) {
        const rule = getCanvasAgentConnectionRule(toType);
        const existing = context?.incomingFromByNodeId?.get(to) ?? [];
        const uniqueIncoming = new Set([...existing, from]);
        if (rule?.maxIncoming && uniqueIncoming.size > rule.maxIncoming) {
          return {
            ok: false,
            error: `${toType} accepts at most ${rule.maxIncoming} incoming reference connection(s)`,
          };
        }
        if (rule?.maxReferenceIncoming && rule.referenceFrom?.length) {
          const referenceIncoming = [...uniqueIncoming].filter((nodeId) => {
            const type = context?.nodeTypesById?.get(nodeId);
            return Boolean(type && (rule.referenceFrom?.includes(type) || explicitImageDownstream && type === 'gen-image'));
          });
          if (referenceIncoming.length > rule.maxReferenceIncoming) {
            return {
              ok: false,
              error: `${toType} accepts at most ${rule.maxReferenceIncoming} incoming reference connection(s)`,
            };
          }
        }
      }
      return { ok: true };
    }
    case 'connect_multi_refs': {
      const to = String(payload.to || payload.toNodeId || '').trim();
      const raw = payload.fromNodes ?? payload.refs ?? payload.from;
      const list = Array.isArray(raw)
        ? raw.map((v) => String(v).trim()).filter(Boolean)
        : typeof raw === 'string' && raw.trim()
          ? [raw.trim()]
          : [];
      if (!to || list.length === 0) {
        return { ok: false, error: 'connect_multi_refs requires to and fromNodes[]' };
      }
      if (!context?.skipNodeExistenceCheck) {
        const missing = [to, ...list].filter((value) => !resolveNodeIdExists(value, context));
        if (missing.length > 0) {
          return {
            ok: false,
            error: `node not found on canvas: ${missing.join(', ')}; use find_canvas_nodes to get real node ids`,
          };
        }
      }
      const toType = context?.nodeTypesById?.get(to);
      if (toType) {
        if (isExistingReferenceRoleAnnotation('connect_multi_refs', payload, context?.connections)) {
          return { ok: true };
        }
        const rule = getCanvasAgentConnectionRule(toType);
        const existing = context?.incomingFromByNodeId?.get(to) ?? [];
        const uniqueIncoming = new Set([...existing, ...list]);
        if (rule?.maxIncoming && uniqueIncoming.size > rule.maxIncoming) {
          return {
            ok: false,
            error: `${toType} accepts at most ${rule.maxIncoming} incoming reference connection(s)`,
          };
        }
        if (rule?.maxReferenceIncoming && rule.referenceFrom?.length) {
          const referenceIncoming = [...uniqueIncoming].filter((nodeId) => {
            const type = context?.nodeTypesById?.get(nodeId);
            return Boolean(type && rule.referenceFrom?.includes(type));
          });
          if (referenceIncoming.length > rule.maxReferenceIncoming) {
            return {
              ok: false,
              error: `${toType} accepts at most ${rule.maxReferenceIncoming} incoming reference connection(s)`,
            };
          }
        }
        for (const from of list) {
          const fromType = context?.nodeTypesById?.get(from);
          if (fromType && !isCanvasAgentConnectionAllowed(fromType, toType)) {
            return {
              ok: false,
              error: `connection not allowed by capabilities: ${fromType} → ${toType}`,
            };
          }
        }
      }
      return { ok: true };
    }
    case 'select_node': {
      const nodeId = String(payload.nodeId || payload.id || '').trim();
      if (!nodeId) return { ok: false, error: 'select_node requires nodeId' };
      if (!context?.skipNodeExistenceCheck && !resolveNodeIdExists(nodeId, context)) {
        return {
          ok: false,
          error: `node not found on canvas: ${nodeId}; use find_canvas_nodes to get real node ids`,
        };
      }
      return { ok: true };
    }
    case 'arrange_nodes': {
      const ids = Array.isArray(payload.nodeIds) ? payload.nodeIds.map((id) => String(id).trim()).filter(Boolean) : [];
      if (ids.length < 2) return { ok: false, error: 'arrange_nodes requires nodeIds[] with at least 2 ids' };
      if (payload.mode != null && !['grid', 'horizontal', 'vertical', 'flow'].includes(String(payload.mode))) {
        return { ok: false, error: 'arrange_nodes mode must be flow, grid, horizontal or vertical' };
      }
      if (!context?.skipNodeExistenceCheck) {
        const missing = ids.filter((id) => !resolveNodeIdExists(id, context));
        if (missing.length) return { ok: false, error: `node not found on canvas: ${missing.join(', ')}` };
      }
      return { ok: true };
    }
    case 'rename_project': {
      const name = String(payload.name ?? payload.projectName ?? '').trim();
      if (!name) return { ok: false, error: 'rename_project requires name' };
      if (Array.from(name).length > 80) return { ok: false, error: 'rename_project name must be at most 80 characters' };
      return { ok: true };
    }
    case 'delete_node': {
      const nodeId = String(payload.nodeId || payload.id || '').trim();
      if (!nodeId) return { ok: false, error: 'delete_node requires nodeId' };
      if (!context?.skipNodeExistenceCheck && !resolveNodeIdExists(nodeId, context)) {
        return {
          ok: false,
          error: `node not found on canvas: ${nodeId}; use find_canvas_nodes to get real node ids`,
        };
      }
      return { ok: true };
    }
    case 'write_text': {
      const text = String(payload.content || payload.text || payload.prompt || '').trim();
      if (!text) return { ok: false, error: 'write_text requires content' };
      if ([...text].length > 8000) return { ok: false, error: 'write_text content is too long' };
      const encodingCheck = validatePromptEncoding({ prompt: text });
      if (!encodingCheck.ok) return encodingCheck;
      return { ok: true };
    }
    case 'cleanup_orphan_nodes':
    case 'undo':
    case 'redo':
      return { ok: true };
    case 'director_create':
      return payload.ops === undefined || Array.isArray(payload.ops) ? { ok: true } : { ok: false, error: 'director_create ops must be an array' };
    case 'director_get_scene':
    case 'director_edit_scene':
    case 'director_capture': {
      const nodeId = String(payload.nodeId || payload.id || '').trim();
      if (!nodeId) return { ok: false, error: `${normalized} requires nodeId` };
      const nodeType = context?.nodeTypesById?.get(nodeId);
      if (!context?.skipNodeExistenceCheck && context?.nodeTypesById && !nodeType) {
        return { ok: false, error: `node not found on canvas: ${nodeId}` };
      }
      if (nodeType && nodeType !== 'director-3d') return { ok: false, error: `${normalized} requires a director-3d node, got ${nodeType}` };
      if (normalized === 'director_edit_scene' && !Array.isArray(payload.ops)) return { ok: false, error: 'director_edit_scene requires ops[]' };
      return { ok: true };
    }
    case 'run_generation': {
      const nodeId = String(payload.nodeId || payload.id || '').trim();
      if (!nodeId) return { ok: false, error: 'run_generation requires nodeId' };
      if (!context?.skipNodeExistenceCheck && !resolveNodeIdExists(nodeId, context)) {
        return {
          ok: false,
          error: `node not found on canvas: ${nodeId}; use find_canvas_nodes to get real node ids`,
        };
      }
      const nodeType = context?.nodeTypesById?.get(nodeId);
      if (nodeType && !RUNNABLE_NODE_TYPES.has(nodeType)) {
        return { ok: false, error: `node type cannot run generation: ${nodeType}` };
      }
      // Inline generation settings use the same public allowlist as update_node.
      return validateCanvasAgentAction('update_node', { payload }, context);
    }
    default:
      return { ok: false, error: `action not allowed: ${normalized}` };
  }
}
