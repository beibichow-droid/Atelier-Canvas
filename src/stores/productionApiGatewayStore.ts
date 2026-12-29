import { useSyncExternalStore } from 'react';

export const PRODUCTION_API_GATEWAY_LS_KEY = 'qiaodoumayi_production_api_gateway_v1';

export type ProductionApiScope = 'read' | 'run' | 'control';
export type ProductionApiCommandAction =
    | 'start_recipe'
    | 'pause_run'
    | 'resume_run'
    | 'cancel_run'
    | 'retry_run';

export type ProductionApiExternalInput = {
    slotId: string;
    kind?: 'image' | 'video' | 'audio' | 'text' | 'character' | 'scene';
    name?: string;
    /** 浏览器/网页素材使用 http(s) 地址。 */
    url?: string;
    /** 桌面连接器使用绝对文件路径。 */
    filePath?: string;
    /** 文案槽可直接传入文本。 */
    text?: string;
    source?: 'browser' | 'desktop' | 'web' | 'api';
};

export type ProductionApiGatewaySettings = {
    enabled: boolean;
    scopes: ProductionApiScope[];
};

export type ProductionApiCommand = {
    commandId: string;
    idempotencyKey: string;
    action: ProductionApiCommandAction;
    recipeId?: string;
    runId?: string;
    bindings?: Record<string, string>;
    inputs?: ProductionApiExternalInput[];
    /** 可选完成回调；仅在 Production Run 进入 completed / failed 后发送。 */
    callbackUrl?: string;
    receivedAt?: number;
};

export type ProductionApiRequestStatus = 'accepted' | 'running' | 'succeeded' | 'failed' | 'duplicate';

export type ProductionApiRequestRecord = {
    commandId: string;
    idempotencyKey: string;
    action: ProductionApiCommandAction;
    status: ProductionApiRequestStatus;
    recipeId?: string;
    runId?: string;
    resultRunId?: string;
    callbackUrl?: string;
    webhookStatus?: 'pending' | 'delivering' | 'delivered' | 'failed';
    webhookAttempts?: number;
    webhookError?: string;
    webhookLastAttemptAt?: number;
    webhookDeliveredAt?: number;
    /** 保留最近一次签名回调体，允许任务离开当前画布后仍可手动重试。 */
    webhookPayload?: Record<string, unknown>;
    duplicateOf?: string;
    error?: string;
    createdAt: number;
    updatedAt: number;
};

export type ProductionApiGatewayState = {
    version: 1;
    settings: ProductionApiGatewaySettings;
    requests: ProductionApiRequestRecord[];
};

type Listener = () => void;

const VALID_SCOPES = new Set<ProductionApiScope>(['read', 'run', 'control']);
const VALID_ACTIONS = new Set<ProductionApiCommandAction>([
    'start_recipe',
    'pause_run',
    'resume_run',
    'cancel_run',
    'retry_run',
]);
const VALID_STATUSES = new Set<ProductionApiRequestStatus>([
    'accepted',
    'running',
    'succeeded',
    'failed',
    'duplicate',
]);
const MAX_REQUESTS = 100;

let state: ProductionApiGatewayState = {
    version: 1,
    settings: { enabled: false, scopes: ['read', 'run'] },
    requests: [],
};
let hydrated = false;
const listeners = new Set<Listener>();

function safeText(value: unknown, max = 200): string {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function safeTime(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function safeWebhookPayload(value: unknown): Record<string, unknown> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    try {
        const serialized = JSON.stringify(value);
        if (serialized.length > 100_000) return undefined;
        return JSON.parse(serialized) as Record<string, unknown>;
    } catch {
        return undefined;
    }
}

export function normalizeProductionApiScopes(value: unknown): ProductionApiScope[] {
    if (!Array.isArray(value)) return ['read', 'run'];
    const scopes = [...new Set(value
        .map((item) => safeText(item, 24).toLowerCase() as ProductionApiScope)
        .filter((item) => VALID_SCOPES.has(item)))] as ProductionApiScope[];
    return scopes;
}

export function normalizeProductionApiBindings(value: unknown): Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .slice(0, 32)
            .map(([slotId, nodeId]) => [safeText(slotId, 128), safeText(nodeId, 128)])
            .filter(([slotId, nodeId]) => Boolean(slotId && nodeId)),
    );
}

export function normalizeProductionApiExternalInputs(value: unknown): ProductionApiExternalInput[] {
    if (!Array.isArray(value)) return [];
    const validKinds = new Set(['image', 'video', 'audio', 'text', 'character', 'scene']);
    const validSources = new Set(['browser', 'desktop', 'web', 'api']);
    return value.slice(0, 8).flatMap((item): ProductionApiExternalInput[] => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
        const raw = item as Record<string, unknown>;
        const slotId = safeText(raw.slotId, 128);
        const name = safeText(raw.name, 240);
        const filePath = safeText(raw.filePath, 2048);
        const inlineText = typeof raw.text === 'string' ? raw.text.trim().slice(0, 100_000) : '';
        const kindRaw = safeText(raw.kind, 32).toLowerCase();
        const sourceRaw = safeText(raw.source, 32).toLowerCase();
        let url = safeText(raw.url, 4096);
        if (url) {
            try {
                const parsed = new URL(url);
                if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return [];
                parsed.hash = '';
                url = parsed.toString();
            } catch {
                return [];
            }
        }
        if (!slotId || Number(Boolean(url)) + Number(Boolean(filePath)) + Number(Boolean(inlineText)) !== 1) return [];
        return [{
            slotId,
            ...(validKinds.has(kindRaw) ? { kind: kindRaw as ProductionApiExternalInput['kind'] } : {}),
            ...(name ? { name } : {}),
            ...(url ? { url } : {}),
            ...(filePath ? { filePath } : {}),
            ...(inlineText ? { text: inlineText } : {}),
            ...(validSources.has(sourceRaw) ? { source: sourceRaw as ProductionApiExternalInput['source'] } : {}),
        }];
    });
}

export function normalizeProductionCallbackUrl(value: unknown): string | undefined {
    const raw = safeText(value, 2048);
    if (!raw) return undefined;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
        if (parsed.username || parsed.password) return undefined;
        parsed.hash = '';
        return parsed.toString();
    } catch {
        return undefined;
    }
}

function normalizeRequest(value: unknown, now: number): ProductionApiRequestRecord | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    const commandId = safeText(raw.commandId, 180);
    const idempotencyKey = safeText(raw.idempotencyKey, 160);
    const action = safeText(raw.action, 40) as ProductionApiCommandAction;
    const status = safeText(raw.status, 24) as ProductionApiRequestStatus;
    if (!commandId || !idempotencyKey || !VALID_ACTIONS.has(action) || !VALID_STATUSES.has(status)) return null;
    const webhookStatusRaw = safeText(raw.webhookStatus, 24);
    const webhookStatus = ['pending', 'delivering', 'delivered', 'failed'].includes(webhookStatusRaw)
        ? webhookStatusRaw as ProductionApiRequestRecord['webhookStatus']
        : undefined;
    return {
        commandId,
        idempotencyKey,
        action,
        status,
        recipeId: safeText(raw.recipeId, 160) || undefined,
        runId: safeText(raw.runId, 180) || undefined,
        resultRunId: safeText(raw.resultRunId, 180) || undefined,
        callbackUrl: normalizeProductionCallbackUrl(raw.callbackUrl),
        webhookStatus: webhookStatus === 'delivering' ? 'pending' : webhookStatus,
        webhookAttempts: Math.max(0, Math.min(20, Math.floor(Number(raw.webhookAttempts) || 0))) || undefined,
        webhookError: safeText(raw.webhookError, 500) || undefined,
        webhookLastAttemptAt: safeTime(raw.webhookLastAttemptAt, 0) || undefined,
        webhookDeliveredAt: safeTime(raw.webhookDeliveredAt, 0) || undefined,
        webhookPayload: safeWebhookPayload(raw.webhookPayload),
        duplicateOf: safeText(raw.duplicateOf, 180) || undefined,
        error: safeText(raw.error, 500) || undefined,
        createdAt: safeTime(raw.createdAt, now),
        updatedAt: safeTime(raw.updatedAt, now),
    };
}

export function normalizeProductionApiGatewayState(value: unknown): ProductionApiGatewayState {
    const now = Date.now();
    const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const settingsRaw = raw.settings && typeof raw.settings === 'object'
        ? raw.settings as Record<string, unknown>
        : {};
    const requests = Array.isArray(raw.requests)
        ? raw.requests
            .map((item) => normalizeRequest(item, now))
            .filter((item): item is ProductionApiRequestRecord => Boolean(item))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, MAX_REQUESTS)
        : [];
    return {
        version: 1,
        settings: {
            enabled: settingsRaw.enabled === true,
            scopes: normalizeProductionApiScopes(settingsRaw.scopes),
        },
        requests,
    };
}

function readDisk(): ProductionApiGatewayState {
    try {
        if (typeof localStorage === 'undefined') return state;
        const raw = localStorage.getItem(PRODUCTION_API_GATEWAY_LS_KEY);
        if (!raw) return state;
        const restored = normalizeProductionApiGatewayState(JSON.parse(raw));
        return {
            ...restored,
            requests: restored.requests.map((item) =>
                item.status === 'accepted' || item.status === 'running'
                    ? {
                        ...item,
                        status: 'failed' as const,
                        error: '应用重启前请求未完成，请先查询生产任务，再使用新的幂等键重试。',
                        updatedAt: Date.now(),
                    }
                    : item),
        };
    } catch {
        return state;
    }
}

function hydrate(): ProductionApiGatewayState {
    if (!hydrated) {
        state = readDisk();
        hydrated = true;
    }
    return state;
}

function emit(): void {
    for (const listener of listeners) listener();
}

function commit(next: ProductionApiGatewayState): ProductionApiGatewayState {
    state = normalizeProductionApiGatewayState(next);
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(PRODUCTION_API_GATEWAY_LS_KEY, JSON.stringify(state));
        }
    } catch {
        /* ignore */
    }
    emit();
    return state;
}

export function subscribeProductionApiGateway(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getProductionApiGatewayState(): ProductionApiGatewayState {
    return hydrate();
}

export function useProductionApiGatewayState(): ProductionApiGatewayState {
    return useSyncExternalStore(
        subscribeProductionApiGateway,
        getProductionApiGatewayState,
        getProductionApiGatewayState,
    );
}

export function setProductionApiGatewayEnabled(enabled: boolean): void {
    const current = hydrate();
    commit({ ...current, settings: { ...current.settings, enabled } });
}

export function setProductionApiGatewayAccess(enabled: boolean, scopes: ProductionApiScope[]): void {
    commit({ ...hydrate(), settings: { enabled, scopes: normalizeProductionApiScopes(scopes) } });
}

export function toggleProductionApiScope(scope: ProductionApiScope): void {
    if (!VALID_SCOPES.has(scope)) return;
    const current = hydrate();
    const exists = current.settings.scopes.includes(scope);
    const scopes = exists
        ? current.settings.scopes.filter((item) => item !== scope)
        : [...current.settings.scopes, scope];
    commit({ ...current, settings: { ...current.settings, scopes } });
}

export function beginProductionApiCommand(command: ProductionApiCommand): {
    record: ProductionApiRequestRecord;
    duplicate?: ProductionApiRequestRecord;
} {
    const current = hydrate();
    const existing = current.requests.find((item) =>
        item.action === command.action && item.idempotencyKey === command.idempotencyKey,
    );
    if (existing) {
        const duplicate: ProductionApiRequestRecord = {
            commandId: command.commandId,
            idempotencyKey: command.idempotencyKey,
            action: command.action,
            status: 'duplicate',
            recipeId: command.recipeId,
            runId: command.runId,
            resultRunId: existing.resultRunId,
            callbackUrl: normalizeProductionCallbackUrl(command.callbackUrl),
            duplicateOf: existing.commandId,
            error: existing.error,
            createdAt: command.receivedAt || Date.now(),
            updatedAt: Date.now(),
        };
        if (existing.commandId !== command.commandId) {
            commit({ ...current, requests: [duplicate, ...current.requests] });
        }
        return { record: existing.commandId === command.commandId ? existing : duplicate, duplicate: existing };
    }
    const now = command.receivedAt || Date.now();
    const record: ProductionApiRequestRecord = {
        commandId: command.commandId,
        idempotencyKey: command.idempotencyKey,
        action: command.action,
        status: 'accepted',
        recipeId: command.recipeId,
        runId: command.runId,
        callbackUrl: normalizeProductionCallbackUrl(command.callbackUrl),
        webhookStatus: normalizeProductionCallbackUrl(command.callbackUrl) ? 'pending' : undefined,
        createdAt: now,
        updatedAt: now,
    };
    commit({ ...current, requests: [record, ...current.requests] });
    return { record };
}

export function updateProductionApiRequest(
    commandId: string,
    patch: Partial<Pick<ProductionApiRequestRecord,
        | 'status'
        | 'resultRunId'
        | 'error'
        | 'webhookStatus'
        | 'webhookAttempts'
        | 'webhookError'
        | 'webhookLastAttemptAt'
        | 'webhookDeliveredAt'
        | 'webhookPayload'>>,
): ProductionApiRequestRecord | null {
    const current = hydrate();
    let updated: ProductionApiRequestRecord | null = null;
    const requests = current.requests.map((item) => {
        if (item.commandId !== commandId) return item;
        updated = {
            ...item,
            ...patch,
            error: patch.error === undefined ? item.error : safeText(patch.error, 500) || undefined,
            webhookError: patch.webhookError === undefined
                ? item.webhookError
                : safeText(patch.webhookError, 500) || undefined,
            updatedAt: Date.now(),
        };
        return updated;
    });
    if (!updated) return null;
    commit({ ...current, requests });
    return updated;
}

export function resetProductionApiGatewayForTests(): void {
    state = {
        version: 1,
        settings: { enabled: false, scopes: ['read', 'run'] },
        requests: [],
    };
    hydrated = true;
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(PRODUCTION_API_GATEWAY_LS_KEY);
    } catch {
        /* ignore */
    }
    emit();
}

export function simulateProductionApiGatewayReloadForTests(): void {
    hydrated = false;
    state = {
        version: 1,
        settings: { enabled: false, scopes: ['read', 'run'] },
        requests: [],
    };
}
