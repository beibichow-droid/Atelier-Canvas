/**
 * Chrome 扩展与 Tauri 画布的本机 HTTP 桥（扩展无法注入 WebView）
 * 端口须与 `src-tauri/src/extension_bridge.rs` 中 EXTENSION_BRIDGE_PORT 一致
 */
export const EXTENSION_BRIDGE_PORT = 47328;
export const EXTENSION_BRIDGE_ORIGIN = `http://127.0.0.1:${EXTENSION_BRIDGE_PORT}`;
export const EXTENSION_BRIDGE_PUSH_SKILLS_URL = `${EXTENSION_BRIDGE_ORIGIN}/jiubanbn/push-skills`;

/** Codex 本地桥接（主路径）；兼容旧 /tuai/agent/*、/jiubanbn/agent/* */
export const CANVAS_AGENT_BASE_URL = `${EXTENSION_BRIDGE_ORIGIN}/agent`;
export const CANVAS_AGENT_HEALTH_URL = `${CANVAS_AGENT_BASE_URL}/health`;
export const CANVAS_AGENT_CAPABILITIES_URL = `${CANVAS_AGENT_BASE_URL}/capabilities`;
export const CANVAS_AGENT_STATE_URL = `${CANVAS_AGENT_BASE_URL}/state`;
export const CANVAS_AGENT_ACTION_URL = `${CANVAS_AGENT_BASE_URL}/action`;
export const CANVAS_AGENT_CONNECT_URL = `${CANVAS_AGENT_BASE_URL}/connect`;

/** 仅监听 127.0.0.1、复用本地桥访问密钥的生产自动化 API。 */
export const PRODUCTION_API_BASE_URL = `${EXTENSION_BRIDGE_ORIGIN}/production/v1`;

/** @deprecated 请改用 CANVAS_AGENT_* */
export const LEGACY_CANVAS_AGENT_HEALTH_URL = `${EXTENSION_BRIDGE_ORIGIN}/jiubanbn/agent/health`;
export const LEGACY_CANVAS_AGENT_STATE_URL = `${EXTENSION_BRIDGE_ORIGIN}/jiubanbn/agent/state`;
export const LEGACY_CANVAS_AGENT_ACTION_URL = `${EXTENSION_BRIDGE_ORIGIN}/jiubanbn/agent/action`;

/**
 * 桌面壳（Tauri / Electron）或本机 Vite 页：Chrome 扩展「发送到画布」依赖 47328 本机桥
 *（扩展无法注入 Tauri WebView，必须走 HTTP）。
 */
export function hasLocalExtensionBridgeHost(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
    __LINGO_ELECTRON_NATIVE_SHELL__?: unknown;
    __LINGO_SIDECAR__?: unknown;
  };
  if (w.__TAURI__ || w.__TAURI_INTERNALS__ || w.__LINGO_ELECTRON_NATIVE_SHELL__ || w.__LINGO_SIDECAR__) {
    return true;
  }
  try {
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}
