import {
    getActiveProductionRun,
    getRetainedProductionRun,
    revealProductionRun,
    subscribeProductionRun,
} from './productionRunStore';
import {
    getProductionTriggerState,
    reconcileProductionTriggerRuntime,
    subscribeProductionTriggers,
    updateProductionTrigger,
} from './productionTriggerStore';
import { getProductionRecipe } from './productionRecipeStore';
import {
    changedFolderWatchFiles,
    classifyProductionTriggerFile,
    folderWatchFingerprint,
    mergePendingTriggerFiles,
    shouldFireSchedule,
    shouldFireWatchFolder,
    type ProductionTrigger,
    type ProductionTriggerFileEntry,
} from '../utils/productionTrigger';
import { matchProductionTriggerFilesToRecipe } from '../utils/productionTriggerFiles';
import type { ProductionRecipeExecutionResult } from '../utils/productionRecipeExecution';
import { openProductionCenter } from './productionCenterStore';
import { productionDesktopNotices, type ProductionDesktopNotice } from '../utils/productionNotification';
import { isCanvasViewInteracting } from '../utils/canvasDragState';

const WATCH_POLL_MS = 8_000;
const SCHEDULE_POLL_MS = 20_000;
const DESKTOP_TRIGGER_EVENT = 'production-trigger-fired';
const LIVE = new Set(['queued', 'planning', 'running', 'waiting_generation', 'waiting_approval']);

function createDesktopConsumerId(): string {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return `window-${crypto.randomUUID()}`;
        }
    } catch {
        /* fall through */
    }
    return `window-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const DESKTOP_CONSUMER_ID = createDesktopConsumerId();

type DesktopTriggerEvent = {
    eventId: string;
    fireKey: string;
    triggerId: string;
    kind: 'schedule' | 'watch_folder';
    recipeId: string;
    folderPath?: string;
    files: ProductionTriggerFileEntry[];
    detectedAt: number;
};

type DesktopTriggerSnapshot = {
    engine: 'tauri-background';
    notifyOnFailure: boolean;
    items: ProductionTrigger[];
    pendingEvents: DesktopTriggerEvent[];
};

let started = false;
let watchTimer: number | null = null;
let scheduleTimer: number | null = null;
let unsubscribeRun: (() => void) | null = null;
let unsubscribeTriggers: (() => void) | null = null;
let unlistenDesktopEvent: (() => void) | null = null;
const deliveredNoticeKeys = new Set<string>();
let watchPolling = false;
let schedulePolling = false;
let desktopMode = false;
let desktopGeneration = 0;
let desktopSyncing = false;
let desktopSyncQueued = false;
let desktopDraining = false;
let desktopDrainQueued = false;
let applyingDesktopSnapshot = false;
let desktopFallbackLogged = false;
const inFlightTriggerIds = new Set<string>();
const inFlightDesktopEventIds = new Set<string>();
const retryAfterByTriggerId = new Map<string, number>();

function busy(): boolean {
    const run = getActiveProductionRun();
    return Boolean(run && LIVE.has(run.status));
}

function requestRecipeRun(
    recipeId: string,
    triggerFiles?: { folderPath: string; files: Array<ProductionTriggerFileEntry & { absolutePath: string }> },
): Promise<ProductionRecipeExecutionResult | null> {
    const recipe = getProductionRecipe(recipeId);
    if (!recipe) return Promise.resolve(null);
    return new Promise((resolve) => {
        window.dispatchEvent(new CustomEvent('productionRecipeExecuteRequested', {
            detail: {
                recipeId: recipe.id,
                source: 'trigger',
                triggerFiles,
                resolve,
            },
        }));
    });
}

export async function requestProductionNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
    try {
        if (typeof Notification === 'undefined') return 'unsupported';
        if (Notification.permission === 'granted') return 'granted';
        // WebView 里常把未弹过的权限标成 denied；再请求一次，桌面端以 Windows 通知开关为准
        const next = await Notification.requestPermission();
        return next;
    } catch {
        return 'unsupported';
    }
}

function openNoticeTarget(runId: string, notice: ProductionDesktopNotice): void {
    revealProductionRun(runId);
    openProductionCenter('current', { runId });
    if (notice.nodeId) {
        window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('productionNodeFocusRequested', {
                detail: { nodeId: notice.nodeId },
            }));
        }, 80);
    }
    if (notice.kind === 'delivered' && notice.outputDirectory) {
        void import('@tauri-apps/api/core')
            .then(({ invoke }) => invoke('open_folder_in_explorer', { path: notice.outputDirectory }))
            .catch(() => undefined);
    }
}

async function notifyDesktop(
    runId: string,
    notice: ProductionDesktopNotice,
): Promise<void> {
    try {
        const permission = await requestProductionNotificationPermission();
        if (permission === 'granted') {
            const systemNotice = new Notification(notice.title, { body: notice.body, tag: notice.key });
            systemNotice.onclick = () => {
                window.focus();
                openNoticeTarget(runId, notice);
                systemNotice.close();
            };
        }
    } catch {
        /* ignore */
    }
}

function onRunChanged(): void {
    const run = getRetainedProductionRun();
    if (getProductionTriggerState().notifyOnFailure && run) {
        for (const notice of productionDesktopNotices(run)) {
            if (deliveredNoticeKeys.has(notice.key)) continue;
            deliveredNoticeKeys.add(notice.key);
            while (deliveredNoticeKeys.size > 80) {
                const oldest = deliveredNoticeKeys.values().next().value;
                if (typeof oldest !== 'string') break;
                deliveredNoticeKeys.delete(oldest);
            }
            void notifyDesktop(run.id, notice);
        }
    }
    if (desktopMode && !busy()) void drainDesktopPending(desktopGeneration);
}

function joinFolderFile(folderPath: string, name: string): string {
    const separator = folderPath.includes('\\') ? '\\' : '/';
    return `${folderPath.replace(/[\\/]+$/, '')}${separator}${name}`;
}

async function readFolderSnapshot(folderPath: string): Promise<{
    fingerprint: string;
    files: ProductionTriggerFileEntry[];
}> {
    const { readDir, stat } = await import('@tauri-apps/plugin-fs');
    const entries = await readDir(folderPath);
    const candidates = entries.flatMap((entry) => {
        const name = String(entry.name || '').trim();
        const kind = !entry.isDirectory ? classifyProductionTriggerFile(name) : null;
        return name && kind ? [{ name, kind }] : [];
    }).slice(0, 80);
    const files = await Promise.all(candidates.map(async (entry): Promise<ProductionTriggerFileEntry> => {
        try {
            const info = await stat(joinFolderFile(folderPath, entry.name));
            const mtime = info.mtime instanceof Date ? info.mtime.getTime() : Number(info.mtime);
            return {
                ...entry,
                size: Number.isFinite(info.size) ? info.size : undefined,
                modifiedAt: Number.isFinite(mtime) && mtime > 0 ? mtime : undefined,
            };
        } catch {
            return entry;
        }
    }));
    return {
        files,
        fingerprint: folderWatchFingerprint(files.map((file) => ({ ...file, kind: 'file' }))),
    };
}

async function desktopEventFilesStillStable(
    folderPath: string,
    files: ProductionTriggerFileEntry[],
): Promise<boolean> {
    const { stat } = await import('@tauri-apps/plugin-fs');
    for (const file of files) {
        try {
            const info = await stat(joinFolderFile(folderPath, file.name));
            const mtime = info.mtime instanceof Date ? info.mtime.getTime() : Number(info.mtime);
            if (file.size !== undefined && Number(info.size) !== file.size) return false;
            if (file.modifiedAt !== undefined && Number.isFinite(mtime) && mtime !== file.modifiedAt) return false;
        } catch {
            return false;
        }
    }
    return true;
}

async function pollWatches(): Promise<void> {
    if (watchPolling) return;
    watchPolling = true;
    try {
        // 即使正在生产也继续扫描，把新增文件放进持久化待处理队列。
        for (const trigger of getProductionTriggerState().items) {
            if (trigger.kind !== 'watch_folder' || !trigger.enabled || !trigger.folderPath) continue;
            try {
                const snapshot = await readFolderSnapshot(trigger.folderPath);
                const verdict = shouldFireWatchFolder(trigger, snapshot.fingerprint);
                if (verdict.baseline) {
                    updateProductionTrigger(trigger.id, {
                        lastFingerprint: snapshot.fingerprint,
                        pendingFiles: mergePendingTriggerFiles(trigger.pendingFiles, [], snapshot.files.map((file) => file.name)),
                        lastError: undefined,
                    });
                    continue;
                }
                const changed = changedFolderWatchFiles(trigger.lastFingerprint, snapshot.files);
                const pendingFiles = mergePendingTriggerFiles(
                    trigger.pendingFiles,
                    changed,
                    snapshot.files.map((file) => file.name),
                );
                if (verdict.fire || pendingFiles.length !== (trigger.pendingFiles?.length || 0)) {
                    updateProductionTrigger(trigger.id, {
                        lastFingerprint: snapshot.fingerprint,
                        pendingFiles: pendingFiles.length > 0 ? pendingFiles : undefined,
                        ...(changed.length > 0 ? { lastError: undefined } : {}),
                    });
                }
            } catch (error) {
                updateProductionTrigger(trigger.id, {
                    lastError: error instanceof Error ? error.message : '无法读取监视文件夹',
                });
            }
        }

        if (busy() || inFlightTriggerIds.size > 0) return;
        for (const trigger of getProductionTriggerState().items) {
            if (
                trigger.kind !== 'watch_folder' || !trigger.enabled || !trigger.folderPath ||
                !trigger.pendingFiles?.length || inFlightTriggerIds.has(trigger.id) ||
                (retryAfterByTriggerId.get(trigger.id) || 0) > Date.now()
            ) continue;
            const recipe = getProductionRecipe(String(trigger.recipeId || ''));
            if (!recipe) {
                updateProductionTrigger(trigger.id, { lastError: '未找到对应常用流程' });
                continue;
            }
            const matched = matchProductionTriggerFilesToRecipe(recipe, trigger.pendingFiles);
            if (matched.missingRequiredSlots.length > 0) {
                updateProductionTrigger(trigger.id, {
                    lastError: `等待必填素材：${matched.missingRequiredSlots.map((slot) => slot.label).join('、')}`,
                });
                continue;
            }
            if (matched.matches.length === 0) {
                updateProductionTrigger(trigger.id, { lastError: '待处理文件与常用流程输入类型不匹配' });
                continue;
            }

            const selected = matched.matches.map((item) => item.file);
            inFlightTriggerIds.add(trigger.id);
            updateProductionTrigger(trigger.id, {
                lastRunStatus: 'running',
                lastStartedAt: Date.now(),
                lastCompletedAt: undefined,
                lastError: undefined,
            });
            void requestRecipeRun(recipe.id, {
                    folderPath: trigger.folderPath,
                    files: selected.map((file) => ({
                        ...file,
                        absolutePath: joinFolderFile(trigger.folderPath!, file.name),
                    })),
                }).then((result) => {
                if (!result) {
                    updateProductionTrigger(trigger.id, {
                        lastRunStatus: 'failed',
                        lastCompletedAt: Date.now(),
                        lastError: '未找到对应常用流程',
                    });
                    return;
                }
                const consumed = new Set((result.consumedTriggerFiles || []).map((name) => name.toLocaleLowerCase()));
                const remaining = (getProductionTriggerState().items.find((item) => item.id === trigger.id)?.pendingFiles || [])
                    .filter((file) => !consumed.has(file.name.toLocaleLowerCase()));
                updateProductionTrigger(trigger.id, {
                    pendingFiles: remaining.length > 0 ? remaining : undefined,
                    lastImportedFiles: result.consumedTriggerFiles?.slice(0, 8),
                    lastFiredAt: result.ok ? Date.now() : trigger.lastFiredAt,
                    lastRunStatus: result.ok ? 'success' : 'failed',
                    lastCompletedAt: Date.now(),
                    lastError: result.ok ? undefined : result.error || '自动生产失败',
                });
                if (!result.ok) retryAfterByTriggerId.set(trigger.id, Date.now() + 30_000);
                }).catch((error) => {
                    updateProductionTrigger(trigger.id, {
                        lastRunStatus: 'failed',
                        lastCompletedAt: Date.now(),
                        lastError: error instanceof Error ? error.message : '自动生产失败',
                    });
                    retryAfterByTriggerId.set(trigger.id, Date.now() + 30_000);
                }).finally(() => {
                inFlightTriggerIds.delete(trigger.id);
                });
            return;
        }
    } finally {
        watchPolling = false;
    }
}

async function pollSchedules(): Promise<void> {
    if (busy() || schedulePolling || inFlightTriggerIds.size > 0) return;
    schedulePolling = true;
    try {
        const now = Date.now();
        for (const trigger of getProductionTriggerState().items) {
            if (!shouldFireSchedule(trigger, now)) continue;
            inFlightTriggerIds.add(trigger.id);
            try {
                updateProductionTrigger(trigger.id, {
                    lastRunStatus: 'running',
                    lastStartedAt: now,
                    lastCompletedAt: undefined,
                    lastError: undefined,
                });
                const result = await requestRecipeRun(String(trigger.recipeId || ''));
                if (!result) {
                    updateProductionTrigger(trigger.id, {
                        lastFiredAt: now,
                        lastRunStatus: 'failed',
                        lastCompletedAt: Date.now(),
                        lastError: '未找到对应常用流程',
                    });
                    continue;
                }
                updateProductionTrigger(trigger.id, {
                    lastFiredAt: now,
                    lastRunStatus: result.ok ? 'success' : 'failed',
                    lastCompletedAt: Date.now(),
                    lastError: result.ok ? undefined : result.error || '定时生产失败',
                });
                return;
            } catch (error) {
                updateProductionTrigger(trigger.id, {
                    lastFiredAt: now,
                    lastRunStatus: 'failed',
                    lastCompletedAt: Date.now(),
                    lastError: error instanceof Error ? error.message : '定时生产失败',
                });
                return;
            } finally {
                inFlightTriggerIds.delete(trigger.id);
            }
        }
    } finally {
        schedulePolling = false;
    }
}

function isTauriDesktopRuntime(): boolean {
    if (typeof window === 'undefined') return false;
    return '__TAURI__' in window || '__TAURI_INTERNALS__' in window;
}

function isDesktopCommandUnavailable(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error || '');
    return /not allowed|command not found|unknown command|找不到命令/i.test(message);
}

function applyDesktopSnapshot(snapshot: DesktopTriggerSnapshot): void {
    if (!snapshot || !Array.isArray(snapshot.items)) return;
    applyingDesktopSnapshot = true;
    try {
        reconcileProductionTriggerRuntime(snapshot.items);
    } finally {
        applyingDesktopSnapshot = false;
    }
}

async function invokeDesktopSnapshot(
    command: 'production_trigger_runtime_sync' | 'production_trigger_runtime_take_pending',
): Promise<DesktopTriggerSnapshot> {
    const { invoke } = await import('@tauri-apps/api/core');
    if (command === 'production_trigger_runtime_sync') {
        return invoke<DesktopTriggerSnapshot>(command, { snapshot: getProductionTriggerState() });
    }
    return invoke<DesktopTriggerSnapshot>(command, { consumerId: DESKTOP_CONSUMER_ID });
}

async function renewDesktopEventLease(eventId: string): Promise<void> {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<boolean>('production_trigger_runtime_renew', {
        eventId,
        consumerId: DESKTOP_CONSUMER_ID,
    });
}

async function ackDesktopEvent(
    event: DesktopTriggerEvent,
    result: { success: boolean; consumedFiles?: string[]; error?: string },
): Promise<void> {
    const { invoke } = await import('@tauri-apps/api/core');
    const snapshot = await invoke<DesktopTriggerSnapshot>('production_trigger_runtime_ack', {
        eventId: event.eventId,
        consumerId: DESKTOP_CONSUMER_ID,
        success: result.success,
        consumedFiles: result.consumedFiles ?? null,
        error: result.error ?? null,
    });
    applyDesktopSnapshot(snapshot);
}

async function executeDesktopEvent(event: DesktopTriggerEvent, generation: number): Promise<void> {
    if (!started || generation !== desktopGeneration || busy()) return;
    if (!event?.eventId || inFlightDesktopEventIds.has(event.eventId)) return;
    const trigger = getProductionTriggerState().items.find((item) => item.id === event.triggerId);
    if (!trigger || !trigger.enabled) {
        await ackDesktopEvent(event, { success: false, error: '触发器已停用或不存在' });
        return;
    }
    const recipe = getProductionRecipe(event.recipeId || String(trigger.recipeId || ''));
    if (!recipe) {
        await ackDesktopEvent(event, { success: false, error: '未找到对应常用流程' });
        return;
    }

    inFlightDesktopEventIds.add(event.eventId);
    inFlightTriggerIds.add(trigger.id);
    const leaseTimer = window.setInterval(() => {
        void renewDesktopEventLease(event.eventId).catch((error) => {
            console.warn('[ProductionTrigger] 续租桌面任务失败:', error);
        });
    }, 30_000);
    try {
        let result: ProductionRecipeExecutionResult | null;
        if (event.kind === 'watch_folder') {
            const folderPath = event.folderPath || trigger.folderPath;
            if (!folderPath) {
                await ackDesktopEvent(event, { success: false, error: '未设置监视文件夹' });
                return;
            }
            if (!(await desktopEventFilesStillStable(folderPath, event.files || []))) {
                await ackDesktopEvent(event, {
                    success: false,
                    error: '素材仍在写入或已经变化，等待稳定后再运行',
                });
                return;
            }
            const matched = matchProductionTriggerFilesToRecipe(recipe, event.files || []);
            if (matched.missingRequiredSlots.length > 0) {
                await ackDesktopEvent(event, {
                    success: false,
                    error: `等待必填素材：${matched.missingRequiredSlots.map((slot) => slot.label).join('、')}`,
                });
                return;
            }
            if (matched.matches.length === 0) {
                await ackDesktopEvent(event, { success: false, error: '待处理文件与常用流程输入类型不匹配' });
                return;
            }
            const selected = matched.matches.map((item) => item.file);
            result = await requestRecipeRun(recipe.id, {
                folderPath,
                files: selected.map((file) => ({
                    ...file,
                    absolutePath: joinFolderFile(folderPath, file.name),
                })),
            });
        } else {
            result = await requestRecipeRun(recipe.id);
        }

        if (!result) {
            await ackDesktopEvent(event, { success: false, error: '未找到对应常用流程' });
            return;
        }
        await ackDesktopEvent(event, {
            success: result.ok,
            consumedFiles: result.consumedTriggerFiles,
            error: result.ok ? undefined : result.error || '自动生产失败',
        });
    } catch (error) {
        await ackDesktopEvent(event, {
            success: false,
            error: error instanceof Error ? error.message : '自动生产失败',
        });
    } finally {
        window.clearInterval(leaseTimer);
        inFlightDesktopEventIds.delete(event.eventId);
        inFlightTriggerIds.delete(trigger.id);
    }
}

async function drainDesktopPending(generation: number): Promise<void> {
    if (!started || !desktopMode || generation !== desktopGeneration || busy()) return;
    if (desktopDraining) {
        desktopDrainQueued = true;
        return;
    }
    desktopDraining = true;
    desktopDrainQueued = false;
    try {
        const snapshot = await invokeDesktopSnapshot('production_trigger_runtime_take_pending');
        if (!started || generation !== desktopGeneration) return;
        applyDesktopSnapshot(snapshot);
        for (const event of snapshot.pendingEvents || []) {
            if (!started || generation !== desktopGeneration || busy()) return;
            await executeDesktopEvent(event, generation);
        }
        if ((snapshot.pendingEvents || []).length > 0 && !busy()) {
            // 后台一次只租给当前窗口一个事件；完成后继续领取，避免长时间占住多条任务。
            desktopDrainQueued = true;
        }
    } catch (error) {
        if (isDesktopCommandUnavailable(error)) {
            fallbackToBrowserPolling(error, generation);
        } else {
            console.warn('[ProductionTrigger] 读取桌面后台待执行任务失败:', error);
        }
    } finally {
        desktopDraining = false;
        if (desktopDrainQueued && started && desktopMode && generation === desktopGeneration && !busy()) {
            void drainDesktopPending(generation);
        }
    }
}

async function flushDesktopSync(generation: number): Promise<void> {
    if (desktopSyncing) return;
    desktopSyncing = true;
    try {
        while (started && desktopMode && generation === desktopGeneration && desktopSyncQueued) {
            desktopSyncQueued = false;
            const snapshot = await invokeDesktopSnapshot('production_trigger_runtime_sync');
            if (!started || generation !== desktopGeneration) return;
            applyDesktopSnapshot(snapshot);
            if (!busy()) await drainDesktopPending(generation);
        }
    } catch (error) {
        if (isDesktopCommandUnavailable(error)) {
            fallbackToBrowserPolling(error, generation);
        } else {
            console.warn('[ProductionTrigger] 同步桌面后台触发器失败:', error);
        }
    } finally {
        desktopSyncing = false;
        if (desktopSyncQueued && started && desktopMode && generation === desktopGeneration) {
            void flushDesktopSync(generation);
        }
    }
}

function queueDesktopSync(generation: number): void {
    if (!started || !desktopMode || generation !== desktopGeneration || applyingDesktopSnapshot) return;
    desktopSyncQueued = true;
    void flushDesktopSync(generation);
}

/**
 * 画布手势期间跳过本轮轮询：定时器本身很轻，但回调会做文件指纹比对 / IPC，
 * 与平移跟手帧抢主线程。跳过的这一轮不补偿，下个周期自然重试。
 */
function runPollWhenIdle(run: () => void | Promise<void>): void {
    if (isCanvasViewInteracting()) return;
    void run();
}

function startBrowserPolling(): void {
    if (scheduleTimer != null || watchTimer != null) return;
    scheduleTimer = window.setInterval(() => runPollWhenIdle(pollSchedules), SCHEDULE_POLL_MS);
    watchTimer = window.setInterval(() => runPollWhenIdle(pollWatches), WATCH_POLL_MS);
    runPollWhenIdle(pollSchedules);
    runPollWhenIdle(pollWatches);
}

function fallbackToBrowserPolling(error: unknown, generation: number): void {
    if (!started || generation !== desktopGeneration) return;
    desktopMode = false;
    desktopSyncQueued = false;
    desktopDrainQueued = false;
    unlistenDesktopEvent?.();
    unlistenDesktopEvent = null;
    unsubscribeTriggers?.();
    unsubscribeTriggers = null;
    desktopWakeCleanup?.();
    desktopWakeCleanup = null;
    if (!desktopFallbackLogged) {
        desktopFallbackLogged = true;
        console.warn('[ProductionTrigger] 桌面后台命令不可用，已切换到页面兼容模式；完整重启桌面应用后将启用后台模式。', error);
    }
    startBrowserPolling();
}

async function startDesktopBackgroundRuntime(generation: number): Promise<void> {
    try {
        const { listen } = await import('@tauri-apps/api/event');
        const unlisten = await listen<DesktopTriggerEvent>(DESKTOP_TRIGGER_EVENT, () => {
            void drainDesktopPending(generation);
        });
        if (!started || generation !== desktopGeneration) {
            unlisten();
            return;
        }
        unlistenDesktopEvent = unlisten;
        unsubscribeTriggers = subscribeProductionTriggers(() => queueDesktopSync(generation));
        const wake = () => { void drainDesktopPending(generation); };
        window.addEventListener('focus', wake);
        document.addEventListener('visibilitychange', wake);
        desktopWakeCleanup = () => {
            window.removeEventListener('focus', wake);
            document.removeEventListener('visibilitychange', wake);
        };
        desktopSyncQueued = true;
        await flushDesktopSync(generation);
    } catch (error) {
        fallbackToBrowserPolling(error, generation);
    }
}

let desktopWakeCleanup: (() => void) | null = null;

async function runBrowserTriggerNow(trigger: ProductionTrigger): Promise<void> {
    if (busy()) throw new Error('当前已有生产任务正在运行');
    const recipe = getProductionRecipe(String(trigger.recipeId || ''));
    if (!recipe) throw new Error('未找到对应常用流程');
    const startedAt = Date.now();
    updateProductionTrigger(trigger.id, {
        lastRunStatus: 'running',
        lastStartedAt: startedAt,
        lastCompletedAt: undefined,
        lastError: undefined,
    });
    try {
        let result: ProductionRecipeExecutionResult | null;
        if (trigger.kind === 'watch_folder') {
            if (!trigger.folderPath || !trigger.pendingFiles?.length) {
                throw new Error('监视文件夹里还没有已稳定的新素材');
            }
            const matched = matchProductionTriggerFilesToRecipe(recipe, trigger.pendingFiles);
            if (matched.missingRequiredSlots.length > 0) {
                throw new Error(`等待必填素材：${matched.missingRequiredSlots.map((slot) => slot.label).join('、')}`);
            }
            const selected = matched.matches.map((item) => item.file);
            if (selected.length === 0) throw new Error('待处理文件与常用流程输入类型不匹配');
            result = await requestRecipeRun(recipe.id, {
                folderPath: trigger.folderPath,
                files: selected.map((file) => ({
                    ...file,
                    absolutePath: joinFolderFile(trigger.folderPath!, file.name),
                })),
            });
        } else {
            result = await requestRecipeRun(recipe.id);
        }
        if (!result?.ok) throw new Error(result?.error || '自动生产失败');
        const consumed = new Set((result.consumedTriggerFiles || []).map((name) => name.toLocaleLowerCase()));
        const remaining = (trigger.pendingFiles || [])
            .filter((file) => !consumed.has(file.name.toLocaleLowerCase()));
        updateProductionTrigger(trigger.id, {
            pendingFiles: remaining.length > 0 ? remaining : undefined,
            lastImportedFiles: result.consumedTriggerFiles?.slice(0, 8),
            lastFiredAt: Date.now(),
            lastRunStatus: 'success',
            lastCompletedAt: Date.now(),
            lastError: undefined,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : '自动生产失败';
        updateProductionTrigger(trigger.id, {
            ...(trigger.kind === 'schedule' ? { lastFiredAt: Date.now() } : {}),
            lastRunStatus: 'failed',
            lastCompletedAt: Date.now(),
            lastError: message,
        });
        throw new Error(message);
    }
}

export async function runProductionTriggerNow(triggerId: string): Promise<void> {
    const trigger = getProductionTriggerState().items.find((item) => item.id === triggerId);
    if (!trigger) throw new Error('自动任务不存在');
    if (!trigger.enabled) throw new Error('自动任务已暂停，请先启用');
    if (busy()) throw new Error('当前已有生产任务正在运行');
    if (desktopMode && isTauriDesktopRuntime()) {
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            const snapshot = await invoke<DesktopTriggerSnapshot>('production_trigger_runtime_run_now', {
                triggerId,
            });
            applyDesktopSnapshot(snapshot);
            await drainDesktopPending(desktopGeneration);
            return;
        } catch (error) {
            if (isDesktopCommandUnavailable(error)) {
                fallbackToBrowserPolling(error, desktopGeneration);
            } else {
                throw error;
            }
        }
    }
    await runBrowserTriggerNow(trigger);
}

export function startProductionTriggerRuntime(): () => void {
    if (started) return stopProductionTriggerRuntime;
    started = true;
    unsubscribeRun = subscribeProductionRun(onRunChanged);
    desktopGeneration += 1;
    desktopFallbackLogged = false;
    desktopMode = isTauriDesktopRuntime();
    if (desktopMode) {
        void startDesktopBackgroundRuntime(desktopGeneration);
    } else {
        startBrowserPolling();
    }
    return stopProductionTriggerRuntime;
}

export function stopProductionTriggerRuntime(): void {
    started = false;
    unsubscribeRun?.();
    unsubscribeRun = null;
    unsubscribeTriggers?.();
    unsubscribeTriggers = null;
    unlistenDesktopEvent?.();
    unlistenDesktopEvent = null;
    desktopWakeCleanup?.();
    desktopWakeCleanup = null;
    if (scheduleTimer != null) window.clearInterval(scheduleTimer);
    if (watchTimer != null) window.clearInterval(watchTimer);
    scheduleTimer = null;
    watchTimer = null;
    watchPolling = false;
    schedulePolling = false;
    desktopMode = false;
    desktopGeneration += 1;
    desktopSyncing = false;
    desktopSyncQueued = false;
    desktopDraining = false;
    desktopDrainQueued = false;
    applyingDesktopSnapshot = false;
    desktopFallbackLogged = false;
    inFlightTriggerIds.clear();
    inFlightDesktopEventIds.clear();
    retryAfterByTriggerId.clear();
}
