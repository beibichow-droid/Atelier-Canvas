/**
 * Codex 本地桥接「复制连接说明」固定格式（生成与校验共用，须与 Rust/Electron 一致）
 */
import { CANVAS_AGENT_BASE_URL } from '../config/extensionBridge';

export const CODEX_BRIDGE_INSTRUCTION_HEAD = '我的桥豆麻衣画布已开启 Codex 本地桥接：';
export const CODEX_BRIDGE_INSTRUCTION_TAIL = '请先 GET /health 和 /capabilities?mode=quick。';
export const CODEX_BRIDGE_BASE_URL_LABEL = 'Base URL: ';
export const CODEX_BRIDGE_AUTH_LABEL = 'Authorization: Bearer ';
export const CODEX_BRIDGE_INSTRUCTION_LINE_COUNT = 4;

export function normalizeCodexBridgeInstructions(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

/** 按固定 4 行模板生成连接说明 */
export function buildCodexLocalBridgeInstructions(token: string): string {
  const trimmed = token.trim();
  return [
    CODEX_BRIDGE_INSTRUCTION_HEAD,
    `${CODEX_BRIDGE_BASE_URL_LABEL}${CANVAS_AGENT_BASE_URL}`,
    `${CODEX_BRIDGE_AUTH_LABEL}${trimmed}`,
    CODEX_BRIDGE_INSTRUCTION_TAIL,
  ].join('\n');
}

export type CodexBridgeInstructionsValidation =
  | { ok: true }
  | { ok: false; error: string };

/** 校验粘贴全文是否与当前 token / Base URL 的固定模板完全一致 */
export function validateCodexLocalBridgeInstructions(
  text: string,
  expectedToken: string,
  expectedBaseUrl: string = CANVAS_AGENT_BASE_URL,
): CodexBridgeInstructionsValidation {
  const normalized = normalizeCodexBridgeInstructions(text);
  const expected = buildCodexLocalBridgeInstructions(expectedToken);
  if (normalized === expected) {
    return { ok: true };
  }

  const lines = normalized.split('\n');
  if (lines.length !== CODEX_BRIDGE_INSTRUCTION_LINE_COUNT) {
    return {
      ok: false,
      error: `连接说明必须为 ${CODEX_BRIDGE_INSTRUCTION_LINE_COUNT} 行（当前 ${lines.length} 行）`,
    };
  }
  if (lines[0] !== CODEX_BRIDGE_INSTRUCTION_HEAD) {
    return { ok: false, error: `首行必须为：${CODEX_BRIDGE_INSTRUCTION_HEAD}` };
  }
  const expectedLine2 = `${CODEX_BRIDGE_BASE_URL_LABEL}${expectedBaseUrl}`;
  if (lines[1] !== expectedLine2) {
    return { ok: false, error: `第二行必须为：${expectedLine2}` };
  }
  const expectedLine3 = `${CODEX_BRIDGE_AUTH_LABEL}${expectedToken.trim()}`;
  if (lines[2] !== expectedLine3) {
    return { ok: false, error: 'Authorization Bearer token 与当前画布 token 不匹配' };
  }
  if (lines[3] !== CODEX_BRIDGE_INSTRUCTION_TAIL) {
    return { ok: false, error: `第四行必须为：${CODEX_BRIDGE_INSTRUCTION_TAIL}` };
  }
  return { ok: true };
}
