/**
 * 项目管理打开 / 保存：清理画布瞬时生成态（不将项目内成片同步到全局生成历史）
 */

import type { CanvasNode, HistoryItem } from '../types';
import { contentStore } from './contentStore';
import { isMediaUnavailablePlaceholderUrl } from './urlConverter';
import {
  resetNodeGeneratingVisualTracking,
  setNodeGeneratingVisual,
} from './canvasNodeGeneratingVisual';
import {
  getGenNodeOssOriginalUrl,
  isOssPublicHttpUrl,
  OSS_REMOTE_URL_SETTING_KEY,
} from './globalOssMaterial';
import {
  healStaleGeneratingHistoryItem,
  isHistoryItemActivelyGenerating,
  markHistoryTaskPollingTerminal,
  freezeHistoryItemDurationMs,
  formatHistoryDurationMs,
  historyItemHasFrozenDuration,
} from './historyTaskLifecycle';

const NODE_TYPES_STRIP_EPHEMERAL_GENERATION: ReadonlySet<string> = new Set([
  'gen-image',
  'gen-video',
  'gen-music',
  'gen-speech',
  'generate-character-video',
  'generate-scene-video',
  'generate-character-image',
  'generate-scene-image',
  'preview',
  'rh-comfy',
  'jimeng-super-resolution',
  'topaz-upscale',
  'fal-rembg',
  'virtual-try-on',
  'motion-control',
  'video-relight',
  'video-analyze',
  'shot-breakdown',
  'script-parse',
]);

/** 打开项目后：阻断旧会话生成任务再次把 isGenerating 写回画布 */
const orphanedCanvasGenerationNodeIds = new Set<string>();

export function orphanCanvasGenerationForProjectOpen(nodeIds: Iterable<string>): void {
  for (const id of nodeIds) {
    const sid = String(id || '').trim();
    if (sid) orphanedCanvasGenerationNodeIds.add(sid);
  }
}

export function isCanvasGenerationOrphanedAfterProjectOpen(nodeId: string): boolean {
  return orphanedCanvasGenerationNodeIds.has(String(nodeId || ''));
}

/** 用户在该节点重新点生成时解除孤儿标记 */
export function noteCanvasGenerationStarted(nodeId: string): void {
  orphanedCanvasGenerationNodeIds.delete(String(nodeId || ''));
}

function isPlayableNodeContent(content: unknown): boolean {
  const c = typeof content === 'string' ? content.trim() : '';
  if (!c || contentStore.isContentRef(c) || isMediaUnavailablePlaceholderUrl(c)) return false;
  return (
    c.startsWith('https://') ||
    c.startsWith('http://') ||
    c.startsWith('blob:') ||
    c.startsWith('data:')
  );
}

/** 生图/生视频节点是否已有可展示的成片媒体 */
export function nodeHasFinishedGenMedia(node: CanvasNode): boolean {
  if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
  if (getGenNodeOssOriginalUrl(node)) return true;
  const st = (node.settings || {}) as Record<string, unknown>;
  const remote = typeof st[OSS_REMOTE_URL_SETTING_KEY] === 'string' ? st[OSS_REMOTE_URL_SETTING_KEY].trim() : '';
  if (remote && (isOssPublicHttpUrl(remote) || /^https?:\/\//i.test(remote))) return true;
  if (isPlayableNodeContent(node.content)) return true;
  const gi = st.generatedImages as Array<{ fullUrl?: string; url?: string }> | undefined;
  if (Array.isArray(gi)) {
    for (const img of gi) {
      const u = String(img?.fullUrl || img?.url || '').trim();
      if (u && !mediaUrlNeedsResolveForOpen(u)) return true;
    }
  }
  return false;
}

function mediaUrlNeedsResolveForOpen(value: string): boolean {
  if (!value) return true;
  if (contentStore.isContentRef(value)) return true;
  if (value.startsWith('blob:')) return true;
  return isMediaUnavailablePlaceholderUrl(value);
}

export type StripEphemeralGenerationOptions = {
  /** 打开项目时清 DOM 生成壳；保存落盘时须 false，避免打断当前画布正在生成的动画 */
  clearVisual?: boolean;
};

/**
 * 清理生成中标记、残留 progress 与（可选）DOM 生成视觉
 */
export function stripEphemeralGenerationStateFromNodes(
  nodes: CanvasNode[],
  options?: StripEphemeralGenerationOptions
): CanvasNode[] {
  const clearVisual = options?.clearVisual !== false;
  return nodes.map((n) => {
    if (!NODE_TYPES_STRIP_EPHEMERAL_GENERATION.has(n.type)) return n;

    const settings = { ...(n.settings || {}) } as Record<string, unknown>;
    const busy = !!n.isGenerating || !!settings.isGenerating;
    const finished = nodeHasFinishedGenMedia(n);
    const progress = settings.progress;
    const staleProgress = typeof progress === 'number' && progress > 0 && progress < 100;

    const staleShotBreakdown =
      n.type === 'shot-breakdown' &&
      (settings.shotBreakdownStatus === 'running' || settings.shotBreakdownStatus === 'grouping');

    if (clearVisual && (n.type === 'gen-image' || n.type === 'gen-video')) {
      setNodeGeneratingVisual(n.id, false);
    }

    if (!busy && !staleProgress && !finished && !staleShotBreakdown) return n;

    const nextSettings = { ...settings };
    delete nextSettings.isGenerating;
    if (staleProgress || finished || busy) {
      nextSettings.progress = finished ? 100 : 0;
    }
    if (staleShotBreakdown) {
      nextSettings.shotBreakdownStatus = settings.shotBreakdownResult ? 'done' : 'idle';
      nextSettings.shotBreakdownProgress = settings.shotBreakdownResult ? 1 : 0;
    }

    return {
      ...n,
      isGenerating: false,
      settings: nextSettings,
    };
  });
}

/** 清除画布上全部节点壳的生成动画 class，并派发 visual=false（驱动秒表集合清空） */
export function clearAllNodeGeneratingVisuals(): void {
  if (typeof document === 'undefined') return;
  const els = document.querySelectorAll<HTMLElement>('.node-wrapper.node-generating-visual, .node-wrapper[data-generating-visual="true"]');
  const ids = new Set<string>(resetNodeGeneratingVisualTracking());
  els.forEach((el) => {
    const id = el.getAttribute('data-node-id');
    if (id) ids.add(id);
    el.classList.remove('node-generating-visual');
    el.classList.remove('node-generating-visual--simple');
    el.removeAttribute('data-generating-visual');
  });
  for (const nodeId of ids) {
    window.dispatchEvent(
      new CustomEvent('canvasNodeGeneratingVisual', {
        detail: { nodeId, active: false },
      })
    );
  }
}

/**
 * 打开项目后：将仍标记为 actively generating、且 sourceNodeId 落在本画布节点上的历史项收敛，
 * 避免全局 history 继续驱动秒表 / 紧凑扫描动画（历史列表本身保留，不清空）。
 */
export function abandonActivelyGeneratingHistoryForCanvasNodes(
  history: HistoryItem[],
  nodeIds: Iterable<string>
): HistoryItem[] {
  const idSet = new Set<string>();
  for (const id of nodeIds) {
    const sid = String(id || '').trim();
    if (sid) idSet.add(sid);
  }
  if (idSet.size === 0 || history.length === 0) return history;

  const finishedAt = Date.now();
  let changed = false;
  const next = history.map((h) => {
    const sid = String(h.sourceNodeId || '').trim();
    if (!sid || !idSet.has(sid)) return h;
    if (!isHistoryItemActivelyGenerating(h)) return h;

    changed = true;
    markHistoryTaskPollingTerminal(String(h.id));

    const healed = healStaleGeneratingHistoryItem(h, finishedAt);
    if (healed !== h) return healed;

    // 尚无成片：收敛为 failed，停止画布「生成中」信号（不删历史条目；不写 errorMsg，避免节点误显错误横幅）
    if (historyItemHasFrozenDuration(h)) {
      return {
        ...h,
        status: 'failed' as const,
        progress: 0,
        errorMsg: undefined,
        durationMs: h.durationMs,
        generationTime: h.generationTime || formatHistoryDurationMs(h.durationMs),
      };
    }
    const durationMs = freezeHistoryItemDurationMs(h, finishedAt);
    const generationTime = h.generationTime || formatHistoryDurationMs(durationMs);
    return {
      ...h,
      status: 'failed' as const,
      progress: 0,
      errorMsg: undefined,
      durationMs,
      ...(generationTime ? { generationTime } : {}),
    };
  });
  return changed ? next : history;
}
