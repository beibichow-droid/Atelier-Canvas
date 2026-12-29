/**
 * Agent 连线纠错：模型常误把 input-image 连到 input-image（复用参考图语义混淆）。
 * 对齐旧版「少拦、能跑通」：在校验失败前把明显错误的连线改写为 input/preview → 空闲 gen。
 * 同时纠错 batch_actions.actions[] 里的非对象项（字符串 / null / 缺 action）。
 */
import {
  CODEX_CREATABLE_NODE_TYPES,
  isCanvasAgentConnectionAllowed,
  LOCAL_BRIDGE_ACTION_WHITELIST,
} from '../config/canvasAgentCapabilities';

type NodeLike = { id: string; type: string };
type ConnLike = { from: string; to: string };

const REFERENCE_TYPES = new Set(['input-image', 'preview']);
const GEN_TYPES = new Set(['gen-image', 'gen-video', 'gen-3d']);
const KNOWN_ACTIONS = new Set(LOCAL_BRIDGE_ACTION_WHITELIST);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * 把 batch 子项纠成合法 `{ action, ... }`；无法纠错则返回 null（调用方应丢弃）。
 * 常见坏形状：null、`"run_generation"`、JSON 字符串、`{ type: "gen-image" }` 无 action、单元素数组。
 */
export function coerceBatchActionItem(item: unknown): Record<string, unknown> | null {
  if (item == null) return null;

  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return coerceBatchActionItem(JSON.parse(trimmed) as unknown);
      } catch {
        return null;
      }
    }
    if (KNOWN_ACTIONS.has(trimmed)) {
      return { action: trimmed };
    }
    return null;
  }

  if (Array.isArray(item)) {
    if (item.length === 1) return coerceBatchActionItem(item[0]);
    return null;
  }

  if (typeof item !== 'object') return null;

  const row = { ...(item as Record<string, unknown>) };
  let action = String(row.action || row.name || row.op || '').trim();
  if (!action && typeof row.type === 'string') {
    const nodeType = row.type.trim();
    if (CODEX_CREATABLE_NODE_TYPES.has(nodeType)) {
      action = 'create_node';
      row.action = action;
      return row;
    }
  }
  if (!action) return null;
  row.action = action;
  return row;
}

/** 清洗 batch_actions.actions[]：纠错或丢弃非法子项，避免整批因某一项非 object 失败 */
export function sanitizeBatchActionsList(actions: unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const item of actions) {
    const coerced = coerceBatchActionItem(item);
    if (coerced) out.push(coerced);
  }
  return out;
}

function findUnboundGenTarget(
  nodes: NodeLike[],
  connections: ConnLike[],
  preferredTo?: string,
): string | null {
  const hasRefIncoming = (nodeId: string) =>
    connections.some((c) => {
      if (c.to !== nodeId) return false;
      const from = nodes.find((n) => n.id === c.from);
      return Boolean(from && REFERENCE_TYPES.has(from.type));
    });

  if (preferredTo) {
    const preferred = nodes.find((n) => n.id === preferredTo);
    if (preferred && GEN_TYPES.has(preferred.type) && !hasRefIncoming(preferred.id)) {
      return preferred.id;
    }
  }

  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (!GEN_TYPES.has(node.type)) continue;
    if (hasRefIncoming(node.id)) continue;
    return node.id;
  }
  return null;
}

/** 纠错单条 connect_nodes payload；无法纠错时原样返回 */
export function healAgentConnectNodesPayload(
  payload: Record<string, unknown>,
  nodes: NodeLike[],
  connections: ConnLike[],
): Record<string, unknown> {
  if (payload.preserveSource === true) return payload;
  const from = String(payload.from || payload.fromNodeId || '').trim();
  const to = String(payload.to || payload.toNodeId || '').trim();
  if (!from || !to || from === to) return payload;

  const fromType = nodes.find((n) => n.id === from)?.type;
  const toType = nodes.find((n) => n.id === to)?.type;
  if (!fromType || !toType) return payload;
  if (isCanvasAgentConnectionAllowed(fromType, toType)) return payload;

  // input/preview → input/preview：意图是复用参考图连到绘画节点
  if (REFERENCE_TYPES.has(fromType) && REFERENCE_TYPES.has(toType)) {
    const genId = findUnboundGenTarget(nodes, connections);
    if (!genId) return payload;
    return {
      ...payload,
      from,
      to: genId,
      fromNodeId: from,
      toNodeId: genId,
      _healedFrom: `${fromType}→${toType}`,
      _healedTo: genId,
    };
  }

  // gen → gen：把 from 改成可用参考图，保留 to
  if (GEN_TYPES.has(fromType) && GEN_TYPES.has(toType)) {
    const ref = [...nodes].reverse().find((n) => REFERENCE_TYPES.has(n.type));
    if (!ref) return payload;
    if (!isCanvasAgentConnectionAllowed(ref.type, toType)) return payload;
    return {
      ...payload,
      from: ref.id,
      to,
      fromNodeId: ref.id,
      toNodeId: to,
      _healedFrom: `${fromType}→${toType}`,
      _healedTo: to,
    };
  }

  // 其它非法组合：若 from 是参考图，尝试把 to 改到空闲 gen
  if (REFERENCE_TYPES.has(fromType)) {
    const genId = findUnboundGenTarget(nodes, connections, to);
    if (!genId || genId === to) return payload;
    return {
      ...payload,
      from,
      to: genId,
      fromNodeId: from,
      toNodeId: genId,
      _healedFrom: `${fromType}→${toType}`,
      _healedTo: genId,
    };
  }

  return payload;
}

/** 纠错 batch_actions.actions[]：先清洗非对象项，再纠错 connect_nodes / connect_multi_refs */
export function healAgentBatchActionsPayload(
  payload: Record<string, unknown>,
  nodes: NodeLike[],
  connections: ConnLike[],
): Record<string, unknown> {
  const actions = payload.actions;
  if (!Array.isArray(actions) || actions.length === 0) return payload;

  const sanitized = sanitizeBatchActionsList(actions);
  if (sanitized.length === 0) return payload;

  const nextActions = sanitized.map((row) => {
    const subAction = String(row.action || '').trim();
    if (subAction !== 'connect_nodes' && subAction !== 'connect_multi_refs') return row;

    const nested = asRecord(row.payload);
    const hasNested = Object.keys(nested).length > 0;
    const target = hasNested ? nested : row;
    if (subAction === 'connect_nodes') {
      const healed = healAgentConnectNodesPayload(target, nodes, connections);
      if (healed === target) return row;
      if (hasNested) {
        return { ...row, payload: healed };
      }
      return { ...row, ...healed };
    }
    return row;
  });

  return { ...payload, actions: nextActions };
}
