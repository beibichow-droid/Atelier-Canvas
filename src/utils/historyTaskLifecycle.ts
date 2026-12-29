import type { HistoryItem } from '../types';
import { isOssPublicHttpUrl } from './globalOssMaterial';

/** 已完成/失败的历史任务 ID：阻止 poll 链继续 schedule */
const historyPollingTerminalIds = new Set<string>();
/** stale generating 首次收敛时刻（同 taskId 只冻结一次耗时） */
const staleHealFinishedAtById = new Map<string, number>();
/** 仅用于阻止本会话残留 poll；历史本体已持久化，不应随任务次数无限增长 */
const MAX_RUNTIME_TASK_LIFECYCLE_IDS = 512;

export function markHistoryTaskPollingTerminal(taskId: string): void {
    const id = String(taskId);
    if (!id) return;
    // 刷新插入顺序，让上限裁剪优先淘汰最久未触达的终态。
    historyPollingTerminalIds.delete(id);
    historyPollingTerminalIds.add(id);
    while (historyPollingTerminalIds.size > MAX_RUNTIME_TASK_LIFECYCLE_IDS) {
        const oldest = historyPollingTerminalIds.values().next().value;
        if (oldest === undefined) break;
        historyPollingTerminalIds.delete(oldest);
        staleHealFinishedAtById.delete(oldest);
    }
}

export function isHistoryTaskPollingTerminal(taskId: string): boolean {
    return historyPollingTerminalIds.has(String(taskId));
}

/** 终态提交失败或后端结果尚未发布时，允许同一任务恢复轮询。 */
export function unmarkHistoryTaskPollingTerminal(taskId: string): void {
    historyPollingTerminalIds.delete(String(taskId));
}

/** 历史项是否已有可展示的生成结果（缩略图 / OSS / 多图等） */
export function historyItemHasDisplayableResult(item: HistoryItem): boolean {
    if (item.status === 'generating') return historyGeneratingHasDisplayableResult(item);
    if (item.type === 'audio') {
        return Boolean(item.audioUrl?.trim() || item.url?.trim() || item._ossRemoteUrl?.trim());
    }
    if (item.mjImages?.some((u) => String(u || '').trim())) return true;
    for (const u of [item.url, item.thumbnailUrl, item._ossRemoteUrl, item.originalUrl]) {
        const s = String(u || '').trim();
        if (!s) continue;
        if (s.startsWith('blob:') || s.startsWith('data:') || isOssPublicHttpUrl(s) || /^https?:\/\//i.test(s)) {
            return true;
        }
    }
    return false;
}

/** status=generating 但已有可展示结果 —— 磁盘 merge / OSS 回写后常见。 */
export function isHistoryItemStaleGenerating(item: HistoryItem): boolean {
    if (item.status !== 'generating') return false;
    // 进度 100% 只代表后端计算结束，结果 URL 可能仍在发布中。没有可展示结果时
    // 绝不能在 HistoryItemCard 内提前标 completed/停止 poll，否则会永久卡空白 100%。
    return historyItemHasDisplayableResult(item);
}

/** 生成中是否已有可展示的结果图（不含仅作参考的 originalUrl，避免扩图等把源图写入 originalUrl 后误判完成） */
function historyGeneratingHasDisplayableResult(item: HistoryItem): boolean {
    if (item.type === 'audio') {
        return Boolean(item.audioUrl?.trim() || item.url?.trim() || item._ossRemoteUrl?.trim());
    }
    // MJ 四宫格复合图已回传（切图前被中断/重启）：复合图 mjOriginalUrl 即有效结果，可 he 为 completed。
    if (item.mjNeedsSplit === true && String(item.mjOriginalUrl || '').trim()) return true;
    if (item.mjImages?.some((u) => String(u || '').trim())) return true;
    for (const u of [item.url, item.thumbnailUrl, item._ossRemoteUrl, item.videoPosterUrl]) {
        const s = String(u || '').trim();
        if (!s) continue;
        if (s.startsWith('blob:') || s.startsWith('data:') || isOssPublicHttpUrl(s) || /^https?:\/\//i.test(s)) {
            return true;
        }
    }
    return false;
}

export function freezeHistoryItemDurationMs(item: HistoryItem, finishedAt = Date.now()): number | undefined {
    if (item.durationMs != null && item.durationMs > 0) return item.durationMs;
    const start = Number(item.startTime);
    if (Number.isFinite(start) && start > 0) return Math.max(0, finishedAt - start);
    return undefined;
}

/**
 * Fal 视频会在 handleResponse 之前就轮询完，调用方若把 pollStartedAt 写成 Date.now()，
 * 耗时会变成 1–几十 ms。完成回写应优先用历史项 startTime（提交时刻）。
 */
const IMPLAUSIBLE_COMPLETION_DURATION_MS = 250;

function historyItemElapsedFromStart(item: HistoryItem, finishedAt: number): number | undefined {
    const start = Number(item.startTime);
    if (!Number.isFinite(start) || start <= 0) return undefined;
    return Math.max(0, finishedAt - start);
}

function durationLooksLikePollStartBug(durationMs: number, fromStart: number | undefined): boolean {
    return (
        durationMs < IMPLAUSIBLE_COMPLETION_DURATION_MS &&
        fromStart != null &&
        fromStart >= IMPLAUSIBLE_COMPLETION_DURATION_MS
    );
}

export function resolveHistoryCompletionDurationMs(
    item: HistoryItem,
    finishedAt = Date.now(),
    fallbackMs?: number,
): number | undefined {
    const fromStart = historyItemElapsedFromStart(item, finishedAt);
    const existing = item.durationMs;
    if (existing != null && existing > 0 && !durationLooksLikePollStartBug(existing, fromStart)) {
        return existing;
    }
    if (fromStart != null && fromStart > 0) return fromStart;
    if (fallbackMs != null && fallbackMs > 0 && !durationLooksLikePollStartBug(fallbackMs, fromStart)) {
        return fallbackMs;
    }
    return fromStart != null && fromStart > 0 ? fromStart : undefined;
}

/** 历史项是否已有冻结的终态耗时（避免 completed 后仍用 Date.now()-startTime 递增） */
export function historyItemHasFrozenDuration(item: HistoryItem): boolean {
    return Boolean(item.generationTime?.trim()) || (item.durationMs != null && item.durationMs > 0);
}

export function formatHistoryDurationMs(durationMs: number | undefined): string | undefined {
    if (durationMs == null || durationMs <= 0) return undefined;
    return durationMs < 1000 ? `${durationMs}ms` : `${(durationMs / 1000).toFixed(1)}s`;
}

/** 将 stale generating 收敛为 completed，并冻结 durationMs / generationTime */
export function healStaleGeneratingHistoryItem(item: HistoryItem, finishedAt?: number): HistoryItem {
    if (!isHistoryItemStaleGenerating(item)) return item;
    const id = String(item.id);
    if (historyItemHasFrozenDuration(item)) {
        markHistoryTaskPollingTerminal(id);
        return {
            ...item,
            status: 'completed',
            progress: 100,
            durationMs: item.durationMs,
            generationTime: item.generationTime || formatHistoryDurationMs(item.durationMs),
        };
    }
    let frozenAt = staleHealFinishedAtById.get(id);
    if (frozenAt == null) {
        frozenAt = finishedAt ?? Date.now();
        staleHealFinishedAtById.set(id, frozenAt);
        while (staleHealFinishedAtById.size > MAX_RUNTIME_TASK_LIFECYCLE_IDS) {
            const oldest = staleHealFinishedAtById.keys().next().value;
            if (oldest === undefined) break;
            staleHealFinishedAtById.delete(oldest);
        }
    }
    const durationMs = freezeHistoryItemDurationMs(item, frozenAt);
    const generationTime = item.generationTime || formatHistoryDurationMs(durationMs);
    markHistoryTaskPollingTerminal(id);
    return {
        ...item,
        status: 'completed',
        progress: 100,
        durationMs,
        ...(generationTime ? { generationTime } : {}),
    };
}

/** 任务正常终态后清除 stale 冻结表（可选，避免 Map 无限增长） */
export function clearStaleHealFinishedAt(taskId: string): void {
    staleHealFinishedAtById.delete(String(taskId));
}

/** 会话回收时仅保留当前仍在内存历史中的任务标记。 */
export function pruneHistoryTaskLifecycle(activeIds: Set<string>): void {
    for (const id of [...historyPollingTerminalIds]) {
        if (!activeIds.has(id)) historyPollingTerminalIds.delete(id);
    }
    for (const id of [...staleHealFinishedAtById.keys()]) {
        if (!activeIds.has(id)) staleHealFinishedAtById.delete(id);
    }
}

/** 智能扩图 / 智能擦除：生产动画挂在下游结果窗，不点亮源节点 */
export function isAuxDownstreamHistoryItem(item: HistoryItem): boolean {
    const target = String(item.targetPreviewId || '').trim();
    if (!target) return false;
    const prompt = String(item.prompt || '');
    return prompt.includes('智能扩图') || prompt.includes('智能擦除');
}

/** 画布运行态 / 生成动画应绑到的节点：扩图擦除用下游窗，其余用源节点 */
export function resolveHistoryRuntimeNodeId(item: HistoryItem): string | null {
    if (isAuxDownstreamHistoryItem(item)) {
        return String(item.targetPreviewId || '').trim() || null;
    }
    const source = String(item.sourceNodeId || '').trim();
    if (source) return source;
    const target = String(item.targetPreviewId || '').trim();
    return target || null;
}

/** 提交阶段（尚无 remoteTaskId）卡住：本地读盘 / POST 挂死 */
export const ABANDONED_CREATE_GENERATING_MS = 6.5 * 60 * 1000;
/** 已有 remoteTaskId 但本会话轮询已死：页面重载后孤儿任务 */
export const ABANDONED_ORPHAN_POLL_GENERATING_MS = 21 * 60 * 1000;

export function historyItemGeneratingAgeMs(item: HistoryItem, now = Date.now()): number | null {
    const start = Number(item.startTime ?? item.timestamp);
    if (!Number.isFinite(start) || start <= 0) return null;
    return Math.max(0, now - start);
}

/**
 * 历史仍标 generating、无可展示结果、且本会话已无活轮询/提交。
 * 88% 假进度卡死即属此类：API 20 分钟超时从未跑到。
 */
export function isAbandonedGeneratingHistoryItem(
    item: HistoryItem,
    options?: { now?: number; sessionAlive?: boolean },
): boolean {
    if (item.status !== 'generating') return false;
    if (historyGeneratingHasDisplayableResult(item)) return false;
    if (options?.sessionAlive) return false;
    // 长视频已收到终态，后台窗口可能仍在等下一帧回填结果，不能当作轮询丢失。
    if (item.type === 'video' && item.remoteTaskId && isHistoryTaskPollingTerminal(item.id)) return false;
    // Harness/Bot owns a separate background host and can recover this paid receipt after reload.
    if (item.harnessImage && (item.flowResultReceipt || item.flowDownloadPending || item.geminiVideoReceipt || item.harnessImage.geminiMusicReceipt || String(item.remoteTaskId || '').trim())) return false;
    const age = historyItemGeneratingAgeMs(item, options?.now ?? Date.now());
    if (age == null) return false;
    return String(item.remoteTaskId || '').trim()
        ? age >= ABANDONED_ORPHAN_POLL_GENERATING_MS
        : age >= ABANDONED_CREATE_GENERATING_MS;
}

export function failAbandonedGeneratingHistoryItem(
    item: HistoryItem,
    finishedAt = Date.now(),
    options?: { sessionAlive?: boolean },
): HistoryItem {
    if (!isAbandonedGeneratingHistoryItem(item, { now: finishedAt, sessionAlive: options?.sessionAlive })) {
        return item;
    }
    markHistoryTaskPollingTerminal(String(item.id));
    const hasRemote = Boolean(String(item.remoteTaskId || '').trim());
    const errorMsg = hasRemote
        ? '生成轮询已中断（页面重载或会话丢失），请点刷新或重新发送'
        : '提交超时：参考图读取或 API 请求未完成，请重试';
    const durationMs = freezeHistoryItemDurationMs(item, finishedAt);
    const generationTime = item.generationTime || formatHistoryDurationMs(durationMs);
    return {
        ...item,
        status: 'failed',
        progress: 0,
        errorMsg,
        durationMs,
        ...(generationTime ? { generationTime } : {}),
    };
}

/** 轮询尚未出图时进度最高 99，避免历史卡停在 100% +「生成中」 */
export function capInFlightGenerationProgress(progress: number): number {
    if (!Number.isFinite(progress)) return 0;
    return Math.max(0, Math.min(99, Math.round(progress)));
}

/** 历史列表通常最新在前：取与 nodeId 关联的最新一条 */
export function pickLatestHistoryForNode(
    history: HistoryItem[] | undefined,
    nodeId: string,
): HistoryItem | undefined {
    for (const h of history ?? []) {
        if (resolveHistoryRuntimeNodeId(h) === nodeId) return h;
        if (!isAuxDownstreamHistoryItem(h) && h.sourceNodeId === nodeId) return h;
    }
    return undefined;
}

/** memo 穿透：同一节点最新历史项 id/status/progress 变化时需重渲染紧凑预览 */
export function historyGeneratingSignatureForNode(
    history: HistoryItem[] | undefined,
    nodeId: string,
): string {
    const h = pickLatestHistoryForNode(history, nodeId);
    if (!h) return '';
    return `${h.id}\x1f${h.status ?? ''}\x1f${h.progress ?? 0}`;
}

/** 是否应驱动画布 / 节点「生成中」计时器 */
export function isHistoryItemActivelyGenerating(item: HistoryItem): boolean {
    if (item.status !== 'generating') return false;
    // MJ 复合图已回传、等待切四图：历史可仍标 generating，但不再驱动节点生成动画/秒表
    if (item.mjNeedsSplit === true && (item.progress ?? 0) >= 99) return false;
    return !historyGeneratingHasDisplayableResult(item) && (item.progress ?? 0) < 100;
}

export function healStaleGeneratingHistoryList(items: HistoryItem[]): HistoryItem[] {
    const finishedAt = Date.now();
    let changed = false;
    const next = items.map((h) => {
        const healed = healStaleGeneratingHistoryItem(h, finishedAt);
        if (healed !== h) {
            changed = true;
            if (healed.status === 'completed' || healed.status === 'failed') {
                markHistoryTaskPollingTerminal(String(h.id));
            }
        }
        return healed;
    });
    return changed ? next : items;
}
