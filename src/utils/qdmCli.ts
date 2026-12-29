/**
 * qiaodoumay CLI 桥接：内置 Chat Agent → CLI（Tauri / Electron sidecar 通用）
 * 执行走原生命令 run_qiaodoumay_cli（node cli/qiaodoumay-cli/bin/qiaodoumay.mjs <args>）。
 * 开关：localStorage['qiaodoumay_cli_mode'] = 'off'（默认） | 'write' | 'all'
 * 默认走应用内桥接，只有用户明确启用时才使用 CLI，避免 CLI 的事件接收回执被误当成任务提交回执。
 */
import { invoke } from '@tauri-apps/api/core';
import { resolveCanvasAgentNodePrompt } from './canvasAgentActionEnvelope';

export type QdmCliMode = 'off' | 'write' | 'all';

export type QdmCliRunResult = {
  ok: boolean;
  code: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
};

const MODE_KEY = 'qiaodoumay_cli_mode';

export function getQdmCliMode(): QdmCliMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    if (v === 'off' || v === 'all' || v === 'write') return v;
  } catch {
    /* ignore */
  }
  return 'off';
}

export function setQdmCliMode(mode: QdmCliMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}

/** 写操作是否走 CLI（'write' / 'all'） */
export function isQdmCliEnabledForWrites(): boolean {
  return getQdmCliMode() !== 'off';
}

/** 原生能力可用（Tauri 或 Electron sidecar 注入的 __TAURI_INTERNALS__） */
export function hasNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

export async function runQdmCli(
  args: string[],
  opts?: { timeoutMs?: number; cliPath?: string },
): Promise<QdmCliRunResult> {
  const timeoutMs = opts?.timeoutMs ?? 180000;
  try {
    const res = await invoke<QdmCliRunResult>('run_qiaodoumay_cli', {
      args,
      cliPath: opts?.cliPath ?? null,
      timeoutMs,
    });
    return res;
  } catch (err) {
    return {
      ok: false,
      code: null,
      timedOut: false,
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
      durationMs: 0,
    };
  }
}

function defined(v: unknown): v is string | number {
  return v !== undefined && v !== null && v !== '';
}

/** execute_canvas_action → qiaodoumay CLI 参数（内联 JSON，不落临时文件） */
export function canvasActionToCliArgs(
  action: string,
  payload: Record<string, unknown>,
): string[] {
  const p = payload ?? {};
  const prompt = resolveCanvasAgentNodePrompt(p);
  const s = {
    ...((p.settings ?? {}) as Record<string, unknown>),
    ...(defined(p.model) ? { model: p.model } : {}),
    ...(defined(p.ratio) ? { ratio: p.ratio } : {}),
    ...(defined(p.resolution) ? { resolution: p.resolution } : {}),
    ...(defined(p.duration) ? { duration: p.duration } : {}),
    ...(defined(p.batchCount) ? { batchCount: p.batchCount } : {}),
    ...(defined(p.platformGroup) ? { platformGroup: p.platformGroup } : {}),
  };
  const settingsJson = Object.keys(s).length ? JSON.stringify(s) : undefined;

  switch (action) {
    case 'create_node': {
      const args = ['create', String(p.type ?? '')];
      if (defined(p.nodeName)) args.push('--name', String(p.nodeName));
      if (defined(prompt)) args.push('--prompt', prompt);
      if (defined(p.x)) args.push('--x', String(p.x));
      if (defined(p.y)) args.push('--y', String(p.y));
      if (defined(p.width)) args.push('--w', String(p.width));
      if (defined(p.height)) args.push('--h', String(p.height));
      if (settingsJson) args.push('--settings-json', settingsJson);
      return args.concat('--json');
    }
    case 'update_node': {
      const args = ['update', String(p.nodeId ?? p.id ?? '')];
      if (defined(prompt)) args.push('--prompt', prompt);
      if (settingsJson) args.push('--settings-json', settingsJson);
      return args.concat('--json');
    }
    case 'connect_nodes': {
      const args = ['connect', String(p.from ?? ''), String(p.to ?? '')];
      if (defined(p.referenceRole)) args.push('--role', String(p.referenceRole));
      if (defined(p.inputType)) args.push('--input-type', String(p.inputType));
      return args.concat('--json');
    }
    case 'connect_multi_refs': {
      const args = ['connect-multi', '--to', String(p.to ?? '')];
      for (const f of Array.isArray(p.fromNodes) ? p.fromNodes : []) {
        args.push('--from', String(f));
      }
      if (defined(p.referenceRole)) args.push('--role', String(p.referenceRole));
      return args.concat('--json');
    }
    case 'run_generation': {
      const args = ['run', String(p.nodeId ?? p.id ?? '')];
      if (defined(prompt)) args.push('--prompt', prompt);
      return args.concat('--json');
    }
    case 'select_node': {
      const args = ['select', String(p.nodeId ?? p.id ?? '')];
      if (p.focus) args.push('--focus');
      return args.concat('--json');
    }
    case 'delete_node':
      return ['delete', String(p.nodeId ?? p.id ?? '')].concat('--json');
    case 'cleanup_orphan_nodes': {
      const args = ['cleanup'];
      for (const id of Array.isArray(p.nodeIds) ? p.nodeIds : []) {
        args.push('--node-ids', String(id));
      }
      return args.concat('--json');
    }
    case 'batch_actions': {
      const list = Array.isArray(p.actions) ? p.actions : [];
      return ['batch', '--inline', JSON.stringify(list)].concat('--json');
    }
    case 'create_image_series': {
      const args = ['series', '--reference', String(p.referenceNodeId ?? '')];
      if (defined(p.model)) args.push('--model', String(p.model));
      if (defined(p.ratio)) args.push('--ratio', String(p.ratio));
      if (defined(p.resolution)) args.push('--resolution', String(p.resolution));
      if (defined(p.platformGroup)) args.push('--platform-group', String(p.platformGroup));
      if (defined(p.columns)) args.push('--columns', String(p.columns));
      const prompts = Array.isArray(p.prompts) ? p.prompts : [];
      args.push('--prompts-json', JSON.stringify(prompts));
      return args.concat('--json');
    }
    default:
      return [];
  }
}

const JSON_FLAGS = new Set(['--settings-json', '--inline', '--prompts-json']);

/** 展示用：qiaodoumay <命令> …（长 JSON 显示为 <json>） */
export function formatQdmCliCommand(action: string, payload: Record<string, unknown>): string {
  try {
    const args = canvasActionToCliArgs(action, payload);
    if (!args.length) return '';
    const pretty = args.map((a) => {
      if (JSON_FLAGS.has(a)) return a;
      if (a.startsWith('{') || a.startsWith('[')) return '<json>';
      return a.includes(' ') ? JSON.stringify(a) : a;
    });
    return `qiaodoumay ${pretty.join(' ')}`;
  } catch {
    return '';
  }
}
