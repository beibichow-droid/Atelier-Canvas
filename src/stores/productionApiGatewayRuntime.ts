import { invoke } from '@tauri-apps/api/core';
import { PRODUCTION_API_BASE_URL } from '../config/extensionBridge';
import type { ProductionRecipeExecutionResult } from '../utils/productionRecipeExecution';
import { requestProductionDeliveryRetry } from '../utils/productionRecovery';
import { productionRunProgress, updateProductionRunStatus, type ProductionRun } from '../utils/productionRun';
import { saveProductionRunCheckpoint } from '../utils/productionRunCheckpoint';
import { ensureLocalBridge, getLocalBridgeInfo } from '../utils/localBridge';
import {
    beginProductionApiCommand,
    getProductionApiGatewayState,
    normalizeProductionApiBindings,
    normalizeProductionCallbackUrl,
    normalizeProductionApiExternalInputs,
    subscribeProductionApiGateway,
    updateProductionApiRequest,
    type ProductionApiCommand,
    type ProductionApiCommandAction,
} from './productionApiGatewayStore';
import {
    cancelProductionQueue,
    getProductionQueueJobs,
    getProductionQueueOccupancy,
    pauseProductionQueue,
    resumeProductionQueue,
    retryFailedProductionQueueJobs,
    subscribeProductionQueue,
} from './productionJobQueueStore';
import {
    getProductionRecipe,
    listProductionRecipes,
    subscribeProductionRecipes,
} from './productionRecipeStore';
import {
    getRetainedProductionRun,
    publishProductionRun,
    subscribeProductionRun,
} from './productionRunStore';

const COMMAND_EVENT = 'production-api-command';
const VALID_ACTIONS = new Set<ProductionApiCommandAction>([
    'start_recipe',
    'pause_run',
    'resume_run',
    'cancel_run',
    'retry_run',
]);
const TERMINAL_RUN_STATUSES = new Set(['completed', 'failed']);

let started = false;
let syncTimer: number | null = null;
let unlistenTauri: (() => void) | null = null;
let unsubscribeApi: (() => void) | null = null;
let unsubscribeRecipes: (() => void) | null = null;
let unsubscribeRun: (() => void) | null = null;
let unsubscribeQueue: (() => void) | null = null;
let lastSettingsKey = '';
let backendUnavailable = false;
let startCommandChain: Promise<void> = Promise.resolve();
let windowCommandListener: EventListener | null = null;
let commandListenerReady = false;
const webhookInFlight = new Set<string>();
const webhookRetryTimers = new Map<string, number>();

function text(value: unknown, max = 180): string {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeCommand(value: unknown): ProductionApiCommand | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    const commandId = text(raw.commandId, 180);
    const idempotencyKey = text(raw.idempotencyKey, 160);
    const action = text(raw.action, 40) as ProductionApiCommandAction;
    if (!commandId || !idempotencyKey || !VALID_ACTIONS.has(action)) return null;
    return {
        commandId,
        idempotencyKey,
        action,
        recipeId: text(raw.recipeId, 160) || undefined,
        runId: text(raw.runId, 180) || undefined,
        bindings: normalizeProductionApiBindings(raw.bindings),
        inputs: normalizeProductionApiExternalInputs(raw.inputs),
        callbackUrl: normalizeProductionCallbackUrl(raw.callbackUrl),
        receivedAt: Number.isFinite(Number(raw.receivedAt)) ? Number(raw.receivedAt) : undefined,
    };
}

export function buildProductionWebhookPayload(
    run: ProductionRun,
    command: Pick<ProductionApiCommand, 'commandId' | 'idempotencyKey'>,
    now = Date.now(),
): Record<string, unknown> {
    return {
        version: 1,
        event: run.status === 'completed' ? 'production.run.completed' : 'production.run.failed',
        deliveryId: `${command.commandId}:${run.status}`,
        occurredAt: now,
        command: {
            commandId: command.commandId,
            idempotencyKey: command.idempotencyKey,
        },
        run: {
            id: run.id,
            projectId: run.projectId,
            recipeId: run.recipeId,
            name: run.name,
            status: run.status,
            progress: productionRunProgress(run),
            startedAt: run.startedAt,
            completedAt: run.completedAt,
            updatedAt: run.updatedAt,
            lastError: run.lastError,
            delivery: run.delivery ? {
                status: run.delivery.status,
                savedCount: run.delivery.files.length,
                error: run.delivery.error,
            } : undefined,
            artifacts: run.artifacts
                .filter((artifact) => artifact.kind === 'output')
                .map((artifact) => ({
                    nodeId: artifact.nodeId,
                    status: artifact.status,
                    error: artifact.error,
                })),
        },
    };
}

export function buildProductionApiSnapshot(input: {
    run: ProductionRun | null;
    now?: number;
}): Record<string, unknown> {
    const now = input.now ?? Date.now();
    const run = input.run;
    const jobs = run ? getProductionQueueJobs(run.id) : getProductionQueueJobs();
    const occupancy = getProductionQueueOccupancy(run?.id);
    const progress = run ? productionRunProgress(run) : null;
    return {
        ok: true,
        version: 1,
        service: 'qiaodoumayi-production-api',
        baseUrl: PRODUCTION_API_BASE_URL,
        updatedAt: now,
        recipes: listProductionRecipes().map((recipe) => ({
            id: recipe.id,
            name: recipe.name,
            version: recipe.currentVersion,
            projectId: recipe.projectId,
            requiredInputs: recipe.slots
                .filter((slot) => slot.role === 'input' && slot.required)
                .map((slot) => ({ id: slot.id, label: slot.label, kind: slot.kind, boundNodeId: slot.boundNodeId })),
            autoSave: recipe.output.autoSave,
        })),
        activeRun: run ? {
            id: run.id,
            projectId: run.projectId,
            recipeId: run.recipeId,
            name: run.name,
            status: run.status,
            currentStep: run.events[run.events.length - 1]?.summary || run.preflight.summary,
            progress,
            startedAt: run.startedAt,
            updatedAt: run.updatedAt,
            lastError: run.lastError,
            delivery: run.delivery ? {
                status: run.delivery.status,
                savedCount: run.delivery.files.length,
                error: run.delivery.error,
            } : undefined,
        } : null,
        queue: {
            ...occupancy,
            jobs: jobs.slice(-80).map((job) => ({
                id: job.id,
                runId: job.runId,
                nodeId: job.nodeId,
                action: job.action,
                status: job.status,
                currentStep: job.currentStep,
                priority: job.priority,
                lastError: job.lastError,
            })),
        },
        apiRequests: getProductionApiGatewayState().requests.slice(0, 80),
    };
}

function isDesktopHost(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window as Window & {
        __TAURI__?: unknown;
        __TAURI_INTERNALS__?: unknown;
        __LINGO_ELECTRON_NATIVE_SHELL__?: unknown;
        __LINGO_SIDECAR__?: unknown;
    };
    return Boolean(
        host.__TAURI__
        || host.__TAURI_INTERNALS__
        || host.__LINGO_ELECTRON_NATIVE_SHELL__
        || host.__LINGO_SIDECAR__,
    );
}

function isTauriHost(): boolean {
    if (typeof window === 'undefined') return false;
    return '__TAURI__' in window || '__TAURI_INTERNALS__' in window;
}

async function configureBackend(): Promise<void> {
    if (!started || !isDesktopHost()) return;
    if (isTauriHost() && !commandListenerReady) return;
    const settings = getProductionApiGatewayState().settings;
    try {
        await ensureLocalBridge();
        await invoke('production_api_gateway_configure', {
            enabled: settings.enabled,
            scopes: settings.scopes,
        });
        backendUnavailable = false;
        if (settings.enabled) await syncBackendNow();
    } catch (error) {
        if (!backendUnavailable) {
            backendUnavailable = true;
            console.warn('[ProductionAPI] 本机生产 API 后台尚未就绪，请完整重启桌面应用后再启用。', error);
        }
    }
}

async function syncBackendNow(): Promise<void> {
    if (!started || backendUnavailable || !isDesktopHost()) return;
    const settings = getProductionApiGatewayState().settings;
    if (!settings.enabled) return;
    try {
        await invoke('production_api_gateway_sync_state', {
            snapshot: buildProductionApiSnapshot({ run: getRetainedProductionRun() }),
        });
    } catch (error) {
        if (!backendUnavailable) {
            backendUnavailable = true;
            console.warn('[ProductionAPI] 无法同步生产状态，请完整重启桌面应用后重试。', error);
        }
    }
}

function scheduleSync(): void {
    if (!started || backendUnavailable) return;
    if (syncTimer != null) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
        syncTimer = null;
        void syncBackendNow();
    }, 80);
}

async function deliverProductionWebhook(commandId: string, run?: ProductionRun): Promise<void> {
    if (webhookInFlight.has(commandId)) return;
    const request = getProductionApiGatewayState().requests.find((item) => item.commandId === commandId);
    if (!request?.callbackUrl) return;
    if (run && request.resultRunId !== run.id) return;
    if (request.webhookStatus === 'delivered' || (request.webhookAttempts ?? 0) >= 3) return;
    const payload = run
        ? buildProductionWebhookPayload(run, request)
        : request.webhookPayload;
    if (!payload) return;
    webhookInFlight.add(commandId);
    const attempts = (request.webhookAttempts ?? 0) + 1;
    updateProductionApiRequest(commandId, {
        webhookStatus: 'delivering',
        webhookAttempts: attempts,
        webhookError: '',
        webhookLastAttemptAt: Date.now(),
        webhookPayload: payload,
    });
    try {
        const ready = await ensureLocalBridge();
        if (!ready) throw new Error('本机服务尚未启动，无法安全签名回调');
        const bridgeInfo = await getLocalBridgeInfo();
        if (!bridgeInfo.token) throw new Error('本机回调签名密钥不可用');
        await invoke('production_webhook_deliver', {
            url: request.callbackUrl,
            payload,
            secret: bridgeInfo.token,
        });
        updateProductionApiRequest(commandId, {
            webhookStatus: 'delivered',
            webhookAttempts: attempts,
            webhookError: '',
            webhookDeliveredAt: Date.now(),
        });
    } catch (error) {
        updateProductionApiRequest(commandId, {
            webhookStatus: 'failed',
            webhookAttempts: attempts,
            webhookError: error instanceof Error ? error.message : String(error),
        });
        if (started && attempts < 3) {
            const existingTimer = webhookRetryTimers.get(commandId);
            if (existingTimer != null) window.clearTimeout(existingTimer);
            const timer = window.setTimeout(() => {
                webhookRetryTimers.delete(commandId);
                void deliverProductionWebhook(commandId);
            }, attempts === 1 ? 1_500 : 5_000);
            webhookRetryTimers.set(commandId, timer);
        }
    } finally {
        webhookInFlight.delete(commandId);
        scheduleSync();
    }
}

function onProductionRunChanged(): void {
    scheduleSync();
    const run = getRetainedProductionRun();
    if (!run || !TERMINAL_RUN_STATUSES.has(run.status)) return;
    if (
        run.status === 'completed'
        && run.delivery?.config.autoSave
        && (run.delivery.status === 'pending' || run.delivery.status === 'saving')
    ) return;
    const requests = getProductionApiGatewayState().requests.filter((item) => (
        item.action === 'start_recipe'
        && item.status === 'succeeded'
        && item.resultRunId === run.id
        && Boolean(item.callbackUrl)
        && item.webhookStatus !== 'delivered'
        && (item.webhookAttempts ?? 0) < 3
    ));
    for (const request of requests) void deliverProductionWebhook(request.commandId, run);
}

export async function retryProductionApiWebhook(commandId: string): Promise<void> {
    const request = getProductionApiGatewayState().requests.find((item) => item.commandId === commandId);
    if (!request?.callbackUrl) throw new Error('这条请求没有配置回调地址');
    let payload = request.webhookPayload;
    if (!payload) {
        const run = getRetainedProductionRun();
        if (!run || request.resultRunId !== run.id || !TERMINAL_RUN_STATUSES.has(run.status)) {
            throw new Error('没有可用于重试的回调结果');
        }
        payload = buildProductionWebhookPayload(run, request);
    }
    const timer = webhookRetryTimers.get(commandId);
    if (timer != null) window.clearTimeout(timer);
    webhookRetryTimers.delete(commandId);
    updateProductionApiRequest(commandId, {
        webhookStatus: 'pending',
        webhookAttempts: 0,
        webhookError: '',
        webhookPayload: payload,
    });
    await deliverProductionWebhook(commandId);
    const latest = getProductionApiGatewayState().requests.find((item) => item.commandId === commandId);
    if (latest?.webhookStatus !== 'delivered') {
        throw new Error(latest?.webhookError || 'Webhook 重试失败');
    }
}

function requestRecipeRun(command: ProductionApiCommand): Promise<ProductionRecipeExecutionResult> {
    return new Promise((resolve) => {
        window.dispatchEvent(new CustomEvent('productionRecipeExecuteRequested', {
            detail: {
                recipeId: command.recipeId,
                source: 'api',
                bindings: command.bindings,
                externalInputs: command.inputs,
                resolve,
            },
        }));
    });
}

function requireRun(runId?: string): ProductionRun {
    const run = getRetainedProductionRun();
    if (!runId) throw new Error('runId 不能为空');
    if (!run || run.id !== runId) throw new Error('当前没有这个可控制的生产任务');
    return run;
}

function publishControlStatus(
    run: ProductionRun,
    status: 'paused' | 'running' | 'waiting_generation',
    summary: string,
): ProductionRun {
    const next = updateProductionRunStatus(run, status, summary);
    publishProductionRun(next);
    saveProductionRunCheckpoint({ run: next });
    return next;
}

async function executeCommand(command: ProductionApiCommand): Promise<string | undefined> {
    if (command.action === 'start_recipe') {
        if (!command.recipeId || !getProductionRecipe(command.recipeId)) {
            throw new Error('Recipe 不存在或已被删除');
        }
        const result = await requestRecipeRun(command);
        if (!result.ok) throw new Error(result.error || 'Recipe 启动失败');
        return result.runId;
    }

    const run = requireRun(command.runId);
    if (command.action === 'pause_run') {
        if (TERMINAL_RUN_STATUSES.has(run.status)) throw new Error('已结束的任务不能暂停');
        pauseProductionQueue({ runId: run.id });
        publishControlStatus(run, 'paused', '本机 API 暂停了生产任务');
        window.dispatchEvent(new CustomEvent('productionRunPauseRequested', { detail: { runId: run.id } }));
        return run.id;
    }
    if (command.action === 'resume_run') {
        if (TERMINAL_RUN_STATUSES.has(run.status)) throw new Error('已结束的任务不能继续');
        resumeProductionQueue({ runId: run.id });
        const occupancy = getProductionQueueOccupancy(run.id);
        publishControlStatus(
            run,
            occupancy.running + occupancy.queued > 0 ? 'waiting_generation' : 'running',
            '本机 API 继续生产任务',
        );
        window.dispatchEvent(new CustomEvent('productionRunResumeRequested', { detail: { runId: run.id } }));
        return run.id;
    }
    if (command.action === 'cancel_run') {
        if (run.status === 'completed') throw new Error('已完成的任务不能取消');
        cancelProductionQueue({ runId: run.id });
        publishControlStatus(run, 'paused', '本机 API 已取消未提交步骤');
        window.dispatchEvent(new CustomEvent('productionRunPauseRequested', { detail: { runId: run.id } }));
        return run.id;
    }

    const retried = retryFailedProductionQueueJobs(run.id);
    let handled = retried.length > 0;
    if (run.delivery?.status === 'failed' && run.delivery.config.directory) {
        requestProductionDeliveryRetry(run.id);
        handled = true;
    }
    if (!handled && (run.status === 'failed' || run.status === 'paused')) {
        resumeProductionQueue({ runId: run.id });
        publishControlStatus(run, 'running', '本机 API 正在重试失败任务');
        window.dispatchEvent(new CustomEvent('productionRunResumeRequested', { detail: { runId: run.id } }));
        handled = true;
    }
    if (!handled) throw new Error('当前任务没有可重试的失败步骤');
    return run.id;
}

async function processCommandPayload(payload: unknown): Promise<void> {
    const command = normalizeCommand(payload);
    if (!command) return;
    const admission = beginProductionApiCommand(command);
    if (admission.duplicate) {
        scheduleSync();
        return;
    }
    updateProductionApiRequest(command.commandId, { status: 'running', error: undefined });
    scheduleSync();
    try {
        const resultRunId = await executeCommand(command);
        updateProductionApiRequest(command.commandId, {
            status: 'succeeded',
            resultRunId,
            error: undefined,
        });
        onProductionRunChanged();
    } catch (error) {
        updateProductionApiRequest(command.commandId, {
            status: 'failed',
            error: error instanceof Error ? error.message : String(error),
        });
    }
    scheduleSync();
}

function enqueueCommand(payload: unknown): void {
    const command = normalizeCommand(payload);
    const run = () => processCommandPayload(command ?? payload)
        .catch((error) => console.warn('[ProductionAPI] 处理外部命令失败:', error));
    if (command?.action === 'start_recipe') {
        startCommandChain = startCommandChain.then(run, run);
    } else {
        void run();
    }
}

function onApiStateChanged(): void {
    const settings = getProductionApiGatewayState().settings;
    const settingsKey = JSON.stringify([settings.enabled, settings.scopes]);
    if (settingsKey !== lastSettingsKey) {
        lastSettingsKey = settingsKey;
        backendUnavailable = false;
        void configureBackend();
    }
    scheduleSync();
}

async function listenTauriCommands(): Promise<void> {
    if (!isTauriHost()) return;
    try {
        const { listen } = await import('@tauri-apps/api/event');
        const unlisten = await listen<ProductionApiCommand>(COMMAND_EVENT, (event) => enqueueCommand(event.payload));
        if (!started) {
            unlisten();
            return;
        }
        unlistenTauri = unlisten;
        commandListenerReady = true;
    } catch (error) {
        console.warn('[ProductionAPI] 无法监听桌面生产命令:', error);
    }
}

export function startProductionApiGatewayRuntime(): () => void {
    if (started) return stopProductionApiGatewayRuntime;
    started = true;
    backendUnavailable = false;
    lastSettingsKey = '';
    commandListenerReady = !isTauriHost();
    windowCommandListener = (event: Event) => enqueueCommand((event as CustomEvent).detail);
    window.addEventListener(COMMAND_EVENT, windowCommandListener);
    unsubscribeApi = subscribeProductionApiGateway(onApiStateChanged);
    unsubscribeRecipes = subscribeProductionRecipes(scheduleSync);
    unsubscribeRun = subscribeProductionRun(onProductionRunChanged);
    unsubscribeQueue = subscribeProductionQueue(scheduleSync);
    if (isTauriHost()) {
        void listenTauriCommands().finally(onApiStateChanged);
    } else {
        onApiStateChanged();
    }
    onProductionRunChanged();

    return stopProductionApiGatewayRuntime;
}

export function stopProductionApiGatewayRuntime(): void {
    started = false;
    if (syncTimer != null) window.clearTimeout(syncTimer);
    syncTimer = null;
    for (const timer of webhookRetryTimers.values()) window.clearTimeout(timer);
    webhookRetryTimers.clear();
    webhookInFlight.clear();
    if (windowCommandListener) {
        window.removeEventListener(COMMAND_EVENT, windowCommandListener);
        windowCommandListener = null;
    }
    unlistenTauri?.();
    unlistenTauri = null;
    unsubscribeApi?.();
    unsubscribeRecipes?.();
    unsubscribeRun?.();
    unsubscribeQueue?.();
    unsubscribeApi = null;
    unsubscribeRecipes = null;
    unsubscribeRun = null;
    unsubscribeQueue = null;
    commandListenerReady = false;
}
