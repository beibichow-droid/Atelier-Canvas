/**
 * Codex 本地桥接：token / 状态 / 日志（Tauri 与 Electron 共用 invoke）
 */
import { invoke } from '@tauri-apps/api/core';
import {
  CANVAS_AGENT_ACTION_URL,
  CANVAS_AGENT_CAPABILITIES_URL,
  CANVAS_AGENT_CONNECT_URL,
  CANVAS_AGENT_HEALTH_URL,
  CANVAS_AGENT_STATE_URL,
  hasLocalExtensionBridgeHost,
} from '../config/extensionBridge';
import { capabilitiesResponseLooksSafe, stateContainsSensitiveFields } from './canvasAgentBridgeState';
import {
  buildCodexLocalBridgeInstructions,
  validateCodexLocalBridgeInstructions,
} from './codexBridgeInstructionsFormat';

export {
  buildCodexLocalBridgeInstructions,
  validateCodexLocalBridgeInstructions,
} from './codexBridgeInstructionsFormat';

export type BridgeActionLog = {
  at: string;
  action: string;
  nodeId?: string | null;
  ok: boolean;
  error?: string | null;
};

export type LocalBridgeInfo = {
  token: string;
  bridgeRunning: boolean;
  capabilitiesAvailable?: boolean;
  agentLinked?: boolean;
  lastRequestAt?: number | null;
  lastActionSummary?: string | null;
  logs: BridgeActionLog[];
};

export function canUseCodexLocalBridge(): boolean {
  return hasLocalExtensionBridgeHost();
}

let lastCapabilitiesPayload: string | null = null;
let capabilitiesPushTimer: number | null = null;

export async function getLocalBridgeInfo(): Promise<LocalBridgeInfo> {
  return invoke<LocalBridgeInfo>('get_local_bridge_info');
}

/** 桌面端：确保 47328 本机桥已拉起（dev 热重载后 Rust 可能未绑定端口） */
export async function ensureLocalBridge(): Promise<boolean> {
  if (!canUseCodexLocalBridge()) return false;
  try {
    return await invoke<boolean>('ensure_extension_bridge');
  } catch {
    return false;
  }
}

export async function resetLocalBridgeToken(): Promise<string> {
  return invoke<string>('reset_local_bridge_token');
}

export async function testLocalBridgeConnection(token: string): Promise<{
  healthOk: boolean;
  capabilitiesOk: boolean;
  connectOk: boolean;
  stateOk: boolean;
  message: string;
}> {
  const authHeaders = token.trim()
    ? { Authorization: `Bearer ${token.trim()}` }
    : undefined;

  let healthOk = false;
  let capabilitiesOk = false;
  let connectOk = false;
  let stateOk = false;

  try {
    const healthRes = await fetch(CANVAS_AGENT_HEALTH_URL, { method: 'GET' });
    const healthJson = await healthRes.json().catch(() => ({}));
    healthOk = healthRes.ok && healthJson?.ok === true;
  } catch {
    healthOk = false;
  }

  try {
    const capRes = await fetch(CANVAS_AGENT_CAPABILITIES_URL, { method: 'GET' });
    const capJson = await capRes.json().catch(() => ({}));
    capabilitiesOk =
      capRes.ok &&
      capJson?.ok === true &&
      Array.isArray(capJson?.nodes) &&
      capJson.nodes.length > 0 &&
      Array.isArray(capJson?.actions) &&
      Array.isArray(capJson?.workflows) &&
      capabilitiesResponseLooksSafe(capJson);
  } catch {
    capabilitiesOk = false;
  }

  try {
    const connectRes = await fetch(CANVAS_AGENT_CONNECT_URL, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        instructions: buildCodexLocalBridgeInstructions(token.trim()),
      }),
    });
    const connectJson = await connectRes.json().catch(() => ({}));
    connectOk = connectRes.ok && connectJson?.ok === true && connectJson?.linked === true;
  } catch {
    connectOk = false;
  }

  try {
    const stateRes = await fetch(CANVAS_AGENT_STATE_URL, {
      method: 'GET',
      headers: authHeaders,
    });
    const stateJson = await stateRes.json().catch(() => ({}));
    stateOk =
      stateRes.ok &&
      stateJson?.ok === true &&
      Array.isArray(stateJson?.nodes) &&
      !stateContainsSensitiveFields(JSON.stringify(stateJson));
  } catch {
    stateOk = false;
  }

  const message = !healthOk
    ? '无法连接本地桥（请确认桌面端已启动）'
    : !capabilitiesOk
      ? 'health 正常，capabilities 未就绪（请稍候刷新）'
      : !connectOk
        ? 'health/capabilities 正常，但连接说明格式校验未通过（须与复制说明完全一致）'
        : stateOk
          ? '连接成功：格式校验、health、capabilities、state 均可用'
          : '格式校验通过，state 需有效 token';

  return { healthOk, capabilitiesOk, connectOk, stateOk, message };
}

export async function probeActionWithoutToken(): Promise<boolean> {
  try {
    const res = await fetch(CANVAS_AGENT_ACTION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_node',
        payload: { type: 'text-node', nodeName: '__bridge_probe__' },
      }),
    });
    return res.status === 401;
  } catch {
    return false;
  }
}

export function formatBridgeTime(ms?: number | null): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return '—';
  }
}

export function pushCanvasAgentCapabilities(body: unknown): void {
  const payload = JSON.stringify(body);
  if (payload === lastCapabilitiesPayload) return;
  if (capabilitiesPushTimer != null) {
    window.clearTimeout(capabilitiesPushTimer);
  }
  capabilitiesPushTimer = window.setTimeout(() => {
    capabilitiesPushTimer = null;
    lastCapabilitiesPayload = payload;
    void fetch(CANVAS_AGENT_CAPABILITIES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    }).catch(() => {});
  }, 800);
}
