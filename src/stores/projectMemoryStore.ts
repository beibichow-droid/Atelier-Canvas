import { useSyncExternalStore } from 'react';
import type { ChatAgentCreativeProject } from '../utils/chatAgentCreativeProject';
import { joinPromptBlocks } from '../utils/chatPromptPrefix';
import {
    consumeMigratedSqliteState,
    getProjectMemoryDbPath,
    isProjectMemorySqliteAvailable,
    projectMemorySqliteGetState,
    projectMemorySqliteRecordUsage,
    projectMemorySqliteSetState,
} from '../utils/projectMemorySqlite';

export type ProjectMemoryScope = 'project' | 'personal';
export type ProjectMemoryLayout = 'scatter' | 'mindmap';
export type ProjectMemoryProjectCategory = 'brand' | 'progress' | 'rules' | 'assets';
export type ProjectMemoryPersonalCategory = 'user' | 'workflow' | 'projects' | 'corrections';
export type ProjectMemoryCategory = ProjectMemoryProjectCategory | ProjectMemoryPersonalCategory;
export type ProjectMemoryEvidenceType = 'canvas_node' | 'history' | 'production_run' | 'recipe' | 'chat' | 'memory_file' | 'bot_chat' | 'harness_chat';
export type ProjectBotMemory = { owner: string; name: string; entryId?: string; topic?: string; by?: string; source?: string };

export type ProjectMemoryEvidence = {
    id: string;
    type: ProjectMemoryEvidenceType;
    sourceId: string;
    /** Chat 证据所属会话；旧数据为空时点击来源会走一次按 messageId 的兼容查找。 */
    sessionId?: string;
    label: string;
    thumbnailUrl?: string;
    assetId?: string;
};

export type ProjectMemoryExperience = {
    kind: 'approved' | 'correction' | 'workflow';
    task: string;
    /** Omitted only when the user explicitly chooses reuse across similar tasks. */
    projectId?: string;
    sourceProjectId?: string;
    signals: string[];
    sourcePrompt?: string;
};

export type ProjectMemoryItem = {
    id: string;
    scope: ProjectMemoryScope;
    projectId: string | null;
    category: ProjectMemoryCategory;
    content: string;
    evidence: ProjectMemoryEvidence[];
    pinned: boolean;
    enabled: boolean;
    status?: 'active' | 'candidate' | 'conflict' | 'expired' | 'deleted' | 'superseded';
    conflictWithIds?: string[];
    supersededById?: string;
    deletedAt?: number;
    restoreUntil?: number;
    deletedPreviousStatus?: 'active' | 'candidate' | 'conflict' | 'expired' | 'superseded';
    deletedPreviousEnabled?: boolean;
    origin: 'manual' | 'agent';
    originKey?: string;
    experience?: ProjectMemoryExperience;
    botMemory?: ProjectBotMemory;
    userEdited?: boolean;
    lastUsedAt?: number;
    useCount?: number;
    expiresAt?: number;
    createdAt: number;
    updatedAt: number;
};

export type ProjectMemoryUsageRecord = {
    id: string;
    memoryId: string;
    projectId: string | null;
    agent: 'canvas' | 'local-skill';
    runId?: string;
    query?: string;
    reason?: string;
    memoryContent?: string;
    usedAt: number;
};

export type ProjectMemoryGraphPoint = { x: number; y: number };
export type ProjectMemoryGraphView = ProjectMemoryGraphPoint & { zoom: number };

export type ProjectMemoryEvolutionEvent = {
    id: string;
    memoryId?: string;
    kind: 'remembered' | 'proposed' | 'updated' | 'confirmed' | 'forgotten' | 'restored' | 'purged' | 'expired' | 'enabled' | 'disabled' | 'settings';
    at: number;
    detail?: string;
};

export type ProjectMemoryState = {
    schemaVersion: 1;
    /** 快照级更新时间，用于 SQLite 与恢复镜像合并时判断哪份 UI 设置更新。 */
    updatedAt: number;
    enabled: boolean;
    learning: { autoCapture: boolean; workflowEvolution: boolean };
    evolutionLog: ProjectMemoryEvolutionEvent[];
    /** 只影响指定聊天会话的记忆注入，不会关闭或删除个人记忆。 */
    sessionDisabled: Record<string, boolean>;
    layout: Record<ProjectMemoryScope, ProjectMemoryLayout>;
    graphPositions: Record<string, Record<string, ProjectMemoryGraphPoint>>;
    graphViews: Record<string, ProjectMemoryGraphView>;
    items: ProjectMemoryItem[];
    usageRecords: ProjectMemoryUsageRecord[];
    /** Permanent deletion markers retain identity only, so old snapshots and automatic sources cannot refill items. */
    deletionMarks: Record<string, number>;
};

export const PROJECT_MEMORY_STORAGE_KEY = 'qiaodoumayi_project_memory_v1';

export const PROJECT_MEMORY_CATEGORIES: ReadonlyArray<{
    id: ProjectMemoryProjectCategory;
    label: string;
}> = [
    { id: 'brand', label: '品牌' },
    { id: 'progress', label: '进展' },
    { id: 'rules', label: '规则' },
    { id: 'assets', label: '素材' },
];

export const PERSONAL_MEMORY_CATEGORIES: ReadonlyArray<{
    id: ProjectMemoryPersonalCategory;
    label: string;
}> = [
    { id: 'user', label: '用户' },
    { id: 'workflow', label: '工作流' },
    { id: 'projects', label: '项目' },
    { id: 'corrections', label: '纠正' },
];

const ALL_CATEGORIES = new Set<ProjectMemoryCategory>([
    ...PROJECT_MEMORY_CATEGORIES.map((item) => item.id),
    ...PERSONAL_MEMORY_CATEGORIES.map((item) => item.id),
]);

const emptyState = (): ProjectMemoryState => ({
    schemaVersion: 1,
    updatedAt: 0,
    enabled: true,
    learning: { autoCapture: true, workflowEvolution: true },
    evolutionLog: [],
    sessionDisabled: {},
    layout: { project: 'scatter', personal: 'scatter' },
    graphPositions: {},
    graphViews: {},
    items: [],
    usageRecords: [],
    deletionMarks: {},
});

export type ProjectMemorySyncStatus = {
    storageMode: 'sqlite' | 'local-mirror' | 'browser';
    dbPath: string | null;
    mirrorEnabled: boolean;
    pending: boolean;
    lastSavedAt: number | null;
    lastMirrorSavedAt: number | null;
    error: string;
};

let state = emptyState();
let hydrated = false;
let sqliteHydrateStarted = false;
let sqliteHydration: Promise<void> | null = null;
let pendingSqliteState: ProjectMemoryState | null = null;
let sqliteWriteInFlight: Promise<void> | null = null;
let pendingMirrorState: ProjectMemoryState | null = null;
let mirrorWriteInFlight: Promise<void> | null = null;
let syncStatus: ProjectMemorySyncStatus = {
    storageMode: isProjectMemorySqliteAvailable() ? 'sqlite' : 'browser',
    dbPath: null,
    mirrorEnabled: false,
    pending: false,
    lastSavedAt: null,
    lastMirrorSavedAt: null,
    error: '',
};
const listeners = new Set<() => void>();
const syncListeners = new Set<() => void>();

function updateSyncStatus(patch: Partial<ProjectMemorySyncStatus>): void {
    const next = { ...syncStatus, ...patch };
    if (
        next.storageMode === syncStatus.storageMode
        && next.dbPath === syncStatus.dbPath
        && next.mirrorEnabled === syncStatus.mirrorEnabled
        && next.pending === syncStatus.pending
        && next.lastSavedAt === syncStatus.lastSavedAt
        && next.lastMirrorSavedAt === syncStatus.lastMirrorSavedAt
        && next.error === syncStatus.error
    ) return;
    syncStatus = next;
    syncListeners.forEach((listener) => listener());
}

export function getProjectMemorySyncStatus(): ProjectMemorySyncStatus {
    return syncStatus;
}

export function subscribeProjectMemorySyncStatus(listener: () => void): () => void {
    syncListeners.add(listener);
    return () => syncListeners.delete(listener);
}

export function useProjectMemorySyncStatus(): ProjectMemorySyncStatus {
    return useSyncExternalStore(subscribeProjectMemorySyncStatus, getProjectMemorySyncStatus, getProjectMemorySyncStatus);
}

function text(value: unknown, max = 1200): string {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function isInlineMediaUrl(value: string): boolean {
    return /^(data:|blob:)/i.test(value);
}

/** 记忆图只存可稳定展示的短链；巨型 data URL 不得入库，否则打开项目记忆会把 b64 渲成红字标签。 */
function sanitizeEvidenceThumbUrl(value: unknown): string | undefined {
    const u = String(value ?? '').trim();
    if (!u || isInlineMediaUrl(u)) return undefined;
    if (/^https?:\/\//i.test(u) || u.startsWith('asset:') || u.startsWith('file:')) {
        return text(u, 2000) || undefined;
    }
    return undefined;
}

function sanitizeEvidenceLabel(value: unknown, fallback: string): string {
    const u = text(String(value ?? '').replace(/data:(?:image|video)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, ''), 180);
    if (!u || isInlineMediaUrl(u) || (/^https?:\/\//i.test(u) && u.length > 96)) {
        return text(fallback, 180) || '图片';
    }
    return u;
}

function projectKey(projectId?: string | null): string {
    return text(projectId, 180) || '__unsaved__';
}

function automaticDeletionKey(item: Pick<ProjectMemoryItem, 'projectId' | 'category' | 'content' | 'originKey'>): string {
    const identity = JSON.stringify([projectKey(item.projectId), item.originKey || null,
        ...(item.originKey ? [] : [item.category, text(item.content)])]);
    // Keep a stable fingerprint, not the deleted memory's body.
    let hash = 14695981039346656037n;
    for (let i = 0; i < identity.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(identity.charCodeAt(i))) * 1099511628211n);
    return `auto:${hash.toString(16)}`;
}

function rememberPurgedItems(items: ProjectMemoryItem[], now: number): Record<string, number> {
    const marks = { ...state.deletionMarks };
    for (const item of items) {
        const deletedAt = Math.max(now, item.updatedAt);
        marks[`id:${item.id}`] = deletedAt;
        if (item.origin === 'agent' || item.scope === 'personal') marks[automaticDeletionKey(item)] = deletedAt;
    }
    return marks;
}

function normalizeDeletionMarks(raw: unknown): Record<string, number> {
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).filter(([key, value]) =>
        /^(id:|auto:)/.test(key) && key.length <= 240 && typeof value === 'number' && Number.isFinite(value) && value >= 0,
    ));
}

function createId(prefix = 'memory'): string {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return `${prefix}-${crypto.randomUUID()}`;
        }
    } catch {
        // ignore
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeEvidence(raw: unknown): ProjectMemoryEvidence[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const result: ProjectMemoryEvidence[] = [];
    for (const entry of raw.slice(0, 24)) {
        if (!entry || typeof entry !== 'object') continue;
        const source = entry as Partial<ProjectMemoryEvidence>;
        const sourceId = text(source.sourceId, 220);
        const type = source.type;
        if (!sourceId || !['canvas_node', 'history', 'production_run', 'recipe', 'chat', 'memory_file', 'bot_chat', 'harness_chat'].includes(String(type))) continue;
        const evidenceId = text(source.id, 220);
        const dedupeKey = type === 'chat' || type === 'bot_chat' || type === 'harness_chat'
            ? `${type}:${text(source.sessionId, 220)}:${sourceId}:${evidenceId || text(source.thumbnailUrl, 4000)}`
            : `${type}:${sourceId}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        result.push({
            id: evidenceId || createId('evidence'),
            type: type as ProjectMemoryEvidenceType,
            sourceId,
            sessionId: type === 'chat' || type === 'bot_chat' || type === 'harness_chat' ? text(source.sessionId, 220) || undefined : undefined,
            label: sanitizeEvidenceLabel(source.label, sourceId),
            thumbnailUrl: sanitizeEvidenceThumbUrl(source.thumbnailUrl),
            ...(text(source.assetId, 220) ? { assetId: text(source.assetId, 220) } : {}),
        });
    }
    return result;
}

function normalizeExperience(value: unknown): ProjectMemoryExperience | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const raw = value as Partial<ProjectMemoryExperience>;
    const task = text(raw.task, 160);
    if (task.length < 2 || !['approved', 'correction', 'workflow'].includes(String(raw.kind))
        || (raw.projectId !== undefined && !text(raw.projectId, 180))) return undefined;
    return { kind: raw.kind!, task, projectId: text(raw.projectId, 180) || undefined,
        sourceProjectId: text(raw.sourceProjectId ?? raw.projectId, 180) || undefined,
        signals: Array.isArray(raw.signals) ? [...new Set(raw.signals.map(id => text(id, 240)).filter(Boolean))].slice(-24) : [],
        sourcePrompt: text(raw.sourcePrompt, 1200) || undefined };
}

function normalizeItem(raw: unknown): ProjectMemoryItem | null {
    if (!raw || typeof raw !== 'object') return null;
    const source = raw as Partial<ProjectMemoryItem>;
    const id = text(source.id, 220);
    const content = text(source.content);
    const scope: ProjectMemoryScope = source.scope === 'personal' ? 'personal' : 'project';
    const category = source.category;
    if (!id || !content || !category || !ALL_CATEGORIES.has(category)) return null;
    if (source.experience !== undefined && !normalizeExperience(source.experience)) return null;
    if (source.botMemory !== undefined && !normalizeBotMemory(source.botMemory)) return null;
    const now = Date.now();
    const expiresAt = Number.isFinite(source.expiresAt) ? Number(source.expiresAt) : undefined;
    const sourceStatus = source.status === 'candidate'
        || source.status === 'conflict'
        || source.status === 'expired'
        || source.status === 'deleted'
        || source.status === 'superseded'
        ? source.status
        : 'active';
    const status = expiresAt
        && expiresAt <= now
        && (sourceStatus === 'candidate' || sourceStatus === 'conflict')
        ? 'expired'
        : sourceStatus;
    return {
        id,
        scope,
        projectId: scope === 'personal' ? null : projectKey(source.projectId),
        category,
        content,
        evidence: normalizeEvidence(source.evidence),
        pinned: Boolean(source.pinned),
        enabled: status === 'expired' ? false : source.enabled !== false,
        status,
        conflictWithIds: Array.isArray(source.conflictWithIds)
            ? source.conflictWithIds.map((id) => text(id, 220)).filter(Boolean).slice(0, 12)
            : undefined,
        supersededById: text(source.supersededById, 220) || undefined,
        deletedAt: Number.isFinite(source.deletedAt) ? Number(source.deletedAt) : undefined,
        restoreUntil: Number.isFinite(source.restoreUntil) ? Number(source.restoreUntil) : undefined,
        deletedPreviousStatus: source.deletedPreviousStatus === 'candidate'
            || source.deletedPreviousStatus === 'conflict'
            || source.deletedPreviousStatus === 'expired'
            || source.deletedPreviousStatus === 'superseded'
            ? source.deletedPreviousStatus
            : source.deletedPreviousStatus === 'active' ? 'active' : undefined,
        deletedPreviousEnabled: typeof source.deletedPreviousEnabled === 'boolean'
            ? source.deletedPreviousEnabled
            : undefined,
        origin: source.origin === 'agent' ? 'agent' : 'manual',
        originKey: text(source.originKey, 240) || undefined,
        experience: normalizeExperience(source.experience),
        botMemory: normalizeBotMemory(source.botMemory),
        userEdited: Boolean(source.userEdited),
        lastUsedAt: Number.isFinite(source.lastUsedAt) ? Number(source.lastUsedAt) : undefined,
        useCount: Math.max(0, Number(source.useCount) || 0),
        expiresAt,
        createdAt: Number.isFinite(source.createdAt) ? Number(source.createdAt) : now,
        updatedAt: Number.isFinite(source.updatedAt) ? Number(source.updatedAt) : now,
    };
}

function normalizeUsageRecords(raw: unknown): ProjectMemoryUsageRecord[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((entry): ProjectMemoryUsageRecord | null => {
        if (!entry || typeof entry !== 'object') return null;
        const source = entry as Partial<ProjectMemoryUsageRecord>;
        const id = text(source.id, 240);
        const memoryId = text(source.memoryId, 220);
        const usedAt = Number(source.usedAt);
        if (!id || !memoryId || !Number.isFinite(usedAt)) return null;
        return {
            id,
            memoryId,
            projectId: text(source.projectId, 180) || null,
            agent: source.agent === 'local-skill' ? 'local-skill' : 'canvas',
            runId: text(source.runId, 220) || undefined,
            query: text(source.query, 800) || undefined,
            reason: text(source.reason, 500) || undefined,
            memoryContent: text(source.memoryContent) || undefined,
            usedAt,
        };
    }).filter((item): item is ProjectMemoryUsageRecord => Boolean(item)).slice(-500);
}

function normalizeSessionDisabled(raw: unknown): Record<string, boolean> {
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>)
        .filter(([key, value]) => Boolean(text(key, 220)) && value === true)
        .slice(-200)
        .map(([key]) => [text(key, 220), true]));
}

function normalizeGraphPositions(raw: unknown): Record<string, Record<string, ProjectMemoryGraphPoint>> {
    if (!raw || typeof raw !== 'object') return {};
    const result: Record<string, Record<string, ProjectMemoryGraphPoint>> = {};
    Object.entries(raw as Record<string, unknown>).slice(-24).forEach(([identity, value]) => {
        if (!value || typeof value !== 'object') return;
        const points: Record<string, ProjectMemoryGraphPoint> = {};
        Object.entries(value as Record<string, unknown>).slice(0, 2200).forEach(([key, rawPoint]) => {
            if (!rawPoint || typeof rawPoint !== 'object') return;
            const point = rawPoint as Partial<ProjectMemoryGraphPoint>;
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
            points[text(key, 260)] = {
                x: Math.max(-10000, Math.min(10000, Number(point.x))),
                y: Math.max(-10000, Math.min(10000, Number(point.y))),
            };
        });
        result[text(identity, 360)] = points;
    });
    return result;
}

function normalizeGraphViews(raw: unknown): Record<string, ProjectMemoryGraphView> {
    if (!raw || typeof raw !== 'object') return {};
    const result: Record<string, ProjectMemoryGraphView> = {};
    Object.entries(raw as Record<string, unknown>).slice(-24).forEach(([identity, rawView]) => {
        if (!rawView || typeof rawView !== 'object') return;
        const view = rawView as Partial<ProjectMemoryGraphView>;
        if (!Number.isFinite(view.x) || !Number.isFinite(view.y) || !Number.isFinite(view.zoom)) return;
        result[text(identity, 360)] = {
            x: Math.max(-20000, Math.min(20000, Number(view.x))),
            y: Math.max(-20000, Math.min(20000, Number(view.y))),
            zoom: Math.max(0.2, Math.min(2, Number(view.zoom))),
        };
    });
    return result;
}

function normalizeState(raw: unknown): ProjectMemoryState {
    if (!raw || typeof raw !== 'object') return emptyState();
    const source = raw as Partial<ProjectMemoryState>;
    return {
        schemaVersion: 1,
        updatedAt: Number.isFinite(source.updatedAt) ? Number(source.updatedAt) : 0,
        enabled: source.enabled !== false,
        learning: {
            autoCapture: source.learning?.autoCapture !== false,
            workflowEvolution: source.learning?.workflowEvolution !== false,
        },
        evolutionLog: Array.isArray(source.evolutionLog) ? source.evolutionLog.filter(event => event
            && typeof event.id === 'string' && Number.isFinite(event.at)
            && ['remembered', 'proposed', 'updated', 'confirmed', 'forgotten', 'restored', 'purged', 'expired', 'enabled', 'disabled', 'settings'].includes(event.kind))
            .map(event => ({ id: text(event.id, 220), memoryId: text(event.memoryId, 220) || undefined,
                kind: event.kind, at: event.at, detail: text(event.detail, 120) || undefined })).slice(-300) : [],
        sessionDisabled: normalizeSessionDisabled(source.sessionDisabled),
        layout: {
            project: source.layout?.project === 'mindmap' ? 'mindmap' : 'scatter',
            personal: source.layout?.personal === 'mindmap' ? 'mindmap' : 'scatter',
        },
        graphPositions: normalizeGraphPositions(source.graphPositions),
        graphViews: normalizeGraphViews(source.graphViews),
        items: Array.isArray(source.items)
            ? source.items.map(normalizeItem).filter((item): item is ProjectMemoryItem => Boolean(item)).slice(-2000)
            : [],
        usageRecords: normalizeUsageRecords(source.usageRecords),
        deletionMarks: normalizeDeletionMarks(source.deletionMarks),
    };
}

/**
 * SQLite 是桌面端主存储，localStorage 是同步恢复镜像。两边不一致时按条目时间合并，
 * 防止启动期间较旧的异步 SQLite 写入把刚产生的记忆覆盖为空。
 */
export function mergeProjectMemoryStateSnapshots(
    localRaw: unknown,
    sqliteRaw: unknown,
): ProjectMemoryState {
    const local = normalizeState(localRaw);
    const sqlite = normalizeState(sqliteRaw);
    const localWeight = local.items.length + local.usageRecords.length + Object.keys(local.graphViews).length;
    const sqliteWeight = sqlite.items.length + sqlite.usageRecords.length + Object.keys(sqlite.graphViews).length;
    const localIsNewer = local.updatedAt === sqlite.updatedAt
        ? localWeight >= sqliteWeight
        : local.updatedAt > sqlite.updatedAt;
    const preferred = localIsNewer ? local : sqlite;
    const fallback = localIsNewer ? sqlite : local;
    const deletionMarks = { ...fallback.deletionMarks };
    for (const [key, time] of Object.entries(preferred.deletionMarks)) {
        deletionMarks[key] = Math.max(deletionMarks[key] ?? 0, time);
    }
    const items = new Map<string, ProjectMemoryItem>();
    [...fallback.items, ...preferred.items].forEach((item) => {
        if ((deletionMarks[`id:${item.id}`] ?? -1) >= item.updatedAt) return;
        if (item.origin === 'agent' && !item.userEdited &&
            deletionMarks[automaticDeletionKey(item)] !== undefined) return;
        const previous = items.get(item.id);
        if (!previous || item.updatedAt >= previous.updatedAt) items.set(item.id, item);
    });
    const usageRecords = new Map<string, ProjectMemoryUsageRecord>();
    [...fallback.usageRecords, ...preferred.usageRecords].forEach((record) => usageRecords.set(record.id, record));
    return normalizeState({
        ...preferred,
        updatedAt: Math.max(local.updatedAt, sqlite.updatedAt),
        graphPositions: { ...fallback.graphPositions, ...preferred.graphPositions },
        graphViews: { ...fallback.graphViews, ...preferred.graphViews },
        deletionMarks,
        items: [...items.values()].sort((a, b) => a.createdAt - b.createdAt),
        usageRecords: [...usageRecords.values()].sort((a, b) => a.usedAt - b.usedAt),
        evolutionLog: [...new Map([...fallback.evolutionLog, ...preferred.evolutionLog].map(event => [event.id, event])).values()]
            .sort((a, b) => a.at - b.at),
    });
}

function writeLocalRecoverySnapshot(snapshot: ProjectMemoryState): void {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(PROJECT_MEMORY_STORAGE_KEY, JSON.stringify(snapshot));
    } catch (error) {
        console.warn('[projectMemoryStore] persist failed:', error);
    }
}

function safeGetDbPath(): string | null {
    try {
        return typeof getProjectMemoryDbPath === 'function' ? getProjectMemoryDbPath() : null;
    } catch {
        return null;
    }
}

function safeConsumeMigratedState(): ProjectMemoryState | null {
    try {
        return typeof consumeMigratedSqliteState === 'function'
            ? consumeMigratedSqliteState<ProjectMemoryState>()
            : null;
    } catch {
        return null;
    }
}

function queueSqliteSnapshot(snapshot: ProjectMemoryState): void {
    if (!isProjectMemorySqliteAvailable()) return;
    // Store an immutable snapshot and coalesce bursts. The loop guarantees an older write can
    // never finish after a newer one and become the persisted source of truth.
    pendingSqliteState = normalizeState(snapshot);
    updateSyncStatus({ pending: true });
    if (sqliteWriteInFlight) return;
    let failed = false;
    sqliteWriteInFlight = (async () => {
        await sqliteHydration?.catch(() => undefined);
        while (pendingSqliteState) {
            const next = pendingSqliteState;
            pendingSqliteState = null;
            try {
                const ok = await projectMemorySqliteSetState(next);
                updateSyncStatus({
                    storageMode: 'sqlite',
                    dbPath: safeGetDbPath(),
                    lastSavedAt: ok ? Date.now() : syncStatus.lastSavedAt,
                    error: ok ? '' : 'SQLite 写入失败，已保留浏览器本地镜像。',
                });
            } catch {
                failed = true;
                updateSyncStatus({ error: 'SQLite 写入失败，已保留浏览器本地镜像。' });
                break;
            }
        }
    })().finally(() => {
        sqliteWriteInFlight = null;
        if (!failed && pendingSqliteState) queueSqliteSnapshot(pendingSqliteState);
        else updateSyncStatus({ pending: Boolean(pendingMirrorState || mirrorWriteInFlight) });
    });
}

function queueMirrorSnapshot(snapshot: ProjectMemoryState): void {
    pendingMirrorState = normalizeState(snapshot);
    if (mirrorWriteInFlight) return;
    let failed = false;
    mirrorWriteInFlight = (async () => {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            if (!localCacheManager.isAvailable()) {
                pendingMirrorState = null;
                updateSyncStatus({ mirrorEnabled: false });
                return;
            }
            updateSyncStatus({
                mirrorEnabled: true,
                storageMode: isProjectMemorySqliteAvailable() ? 'sqlite' : 'local-mirror',
            });
            while (pendingMirrorState) {
                const next = pendingMirrorState;
                pendingMirrorState = null;
                const ok = await localCacheManager.saveProjectMemoryMarkdownFiles([
                    {
                        name: 'project-memory.json',
                        markdown: JSON.stringify(next, null, 2),
                    },
                ]);
                if (ok) updateSyncStatus({ lastMirrorSavedAt: Date.now() });
            }
        } catch {
            failed = true;
            pendingMirrorState = null;
        }
    })().finally(() => {
        mirrorWriteInFlight = null;
        if (!failed && pendingMirrorState) queueMirrorSnapshot(pendingMirrorState);
        else updateSyncStatus({ pending: Boolean(pendingSqliteState || sqliteWriteInFlight) });
    });
}

async function readLocalMirrorSnapshot(): Promise<ProjectMemoryState | null> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (!localCacheManager.isAvailable() || typeof localCacheManager.readProjectMemoryMarkdownFile !== 'function') return null;
        updateSyncStatus({
            mirrorEnabled: true,
            storageMode: isProjectMemorySqliteAvailable() ? 'sqlite' : 'local-mirror',
        });
        const raw = await localCacheManager.readProjectMemoryMarkdownFile('project-memory.json');
        if (!raw) return null;
        return normalizeState(JSON.parse(raw));
    } catch {
        return null;
    }
}

function hydrate(): void {
    if (hydrated) return;
    hydrated = true;
    if (typeof localStorage === 'undefined') return;
    try {
        const raw = localStorage.getItem(PROJECT_MEMORY_STORAGE_KEY);
        if (raw) state = normalizeState(JSON.parse(raw));
    } catch (error) {
        console.warn('[projectMemoryStore] load failed:', error);
    }
    sqliteHydration = hydrateFromSqlite();
}

export async function ensureProjectMemoryHydrated(): Promise<void> { hydrate(); await sqliteHydration; }

async function hydrateFromSqlite(): Promise<void> {
    if (sqliteHydrateStarted) return;
    sqliteHydrateStarted = true;
    const sqliteAvailable = isProjectMemorySqliteAvailable();
    try {
        const loaded = sqliteAvailable ? await projectMemorySqliteGetState<ProjectMemoryState>() : null;
        const migrated = sqliteAvailable ? safeConsumeMigratedState() : null;
        const mirror = await readLocalMirrorSnapshot();
        const dbPath = sqliteAvailable ? safeGetDbPath() : null;
        if (loaded || migrated || mirror) {
            let merged = state;
            if (loaded) merged = mergeProjectMemoryStateSnapshots(merged, loaded);
            if (migrated) merged = mergeProjectMemoryStateSnapshots(merged, migrated);
            if (mirror) merged = mergeProjectMemoryStateSnapshots(merged, mirror);
            state = merged;
            writeLocalRecoverySnapshot(state);
            if (sqliteAvailable) queueSqliteSnapshot(state);
            if (mirror || syncStatus.mirrorEnabled) queueMirrorSnapshot(state);
            updateSyncStatus({
                storageMode: sqliteAvailable ? 'sqlite' : syncStatus.mirrorEnabled ? 'local-mirror' : 'browser',
                dbPath,
                lastSavedAt: loaded ? state.updatedAt || Date.now() : syncStatus.lastSavedAt,
                lastMirrorSavedAt: mirror ? mirror.updatedAt || Date.now() : syncStatus.lastMirrorSavedAt,
            });
            emit();
            return;
        }
        updateSyncStatus({
            storageMode: sqliteAvailable ? 'sqlite' : syncStatus.mirrorEnabled ? 'local-mirror' : 'browser',
            dbPath,
        });
        // 首次升级或读取失败时，保留当前恢复镜像。
        if (sqliteAvailable) queueSqliteSnapshot(state);
    } catch {
        updateSyncStatus({
            storageMode: sqliteAvailable ? 'sqlite' : 'browser',
            error: '读取本地记忆缓存时发生异常，已保留恢复镜像。',
        });
    }
}

/** 缓存目录变更或页面回到前台时重新对齐本地 SQLite 与 JSON 镜像，不丢任何一侧记忆。 */
export async function syncProjectMemoryWithLocalCache(): Promise<ProjectMemorySyncStatus> {
    hydrate();
    await sqliteHydration?.catch(() => undefined);
    const sqliteAvailable = isProjectMemorySqliteAvailable();
    const before = state.updatedAt;
    let merged = state;
    if (sqliteAvailable) {
        const loaded = await projectMemorySqliteGetState<ProjectMemoryState>().catch(() => null);
        const migrated = safeConsumeMigratedState();
        if (loaded) merged = mergeProjectMemoryStateSnapshots(merged, loaded);
        if (migrated) merged = mergeProjectMemoryStateSnapshots(merged, migrated);
    }
    const mirror = await readLocalMirrorSnapshot();
    if (mirror) merged = mergeProjectMemoryStateSnapshots(merged, mirror);
    const dbPath = sqliteAvailable ? safeGetDbPath() : null;
    if (merged !== state) {
        state = merged;
        writeLocalRecoverySnapshot(state);
        emit();
    }
    if (sqliteAvailable) queueSqliteSnapshot(state);
    queueMirrorSnapshot(state);
    await flushProjectMemoryPersistence();
    updateSyncStatus({
        storageMode: sqliteAvailable ? 'sqlite' : syncStatus.mirrorEnabled ? 'local-mirror' : 'browser',
        dbPath,
        ...(merged.updatedAt !== before || state.updatedAt ? { lastSavedAt: Date.now() } : {}),
    });
    return syncStatus;
}

export async function flushProjectMemoryPersistence(): Promise<void> {
    if (pendingSqliteState && !sqliteWriteInFlight) queueSqliteSnapshot(pendingSqliteState);
    if (pendingMirrorState && !mirrorWriteInFlight) queueMirrorSnapshot(pendingMirrorState);
    while (sqliteWriteInFlight || mirrorWriteInFlight) {
        await Promise.all([sqliteWriteInFlight, mirrorWriteInFlight].filter(Boolean));
    }
}

function persist(): void {
    const now = Date.now();
    queueSqliteSnapshot(state);
    writeLocalRecoverySnapshot(state);
    if (!isProjectMemorySqliteAvailable()) updateSyncStatus({ lastSavedAt: now });
    queueMirrorSnapshot(state);
}

function emit(): void {
    listeners.forEach((listener) => listener());
}

function memoryChanges(previous: ProjectMemoryState, next: ProjectMemoryState): ProjectMemoryEvolutionEvent[] {
    if (previous.items === next.items && previous.enabled === next.enabled && previous.learning === next.learning) return [];
    const events: ProjectMemoryEvolutionEvent[] = [];
    const add = (kind: ProjectMemoryEvolutionEvent['kind'], memoryId?: string, detail?: string) =>
        events.push({ id: createId('evolution'), kind, memoryId, detail, at: Date.now() });
    const before = new Map(previous.items.filter(item => item.scope === 'personal').map(item => [item.id, item]));
    for (const item of next.items.filter(item => item.scope === 'personal')) {
        const old = before.get(item.id);
        before.delete(item.id);
        if (!old) add(item.status === 'candidate' || item.status === 'conflict' ? 'proposed' : 'remembered', item.id);
        else if (item.status === 'deleted' && old.status !== 'deleted') add('forgotten', item.id);
        else if (old.status === 'deleted' && item.status !== 'deleted') add('restored', item.id);
        else if (item.status === 'active' && (old.status === 'candidate' || old.status === 'conflict')) add('confirmed', item.id);
        else if (item.status === 'expired' && old.status !== 'expired') add('expired', item.id);
        else if (old.content !== item.content || old.category !== item.category
            || JSON.stringify(old.experience) !== JSON.stringify(item.experience)) add('updated', item.id);
        else if (old.enabled !== item.enabled) add(item.enabled ? 'enabled' : 'disabled', item.id);
    }
    before.forEach(item => add('purged', item.id));
    if (previous.enabled !== next.enabled) add('settings', undefined, next.enabled ? '已开启任务中的记忆调用' : '已暂停任务中的记忆调用');
    for (const key of ['autoCapture', 'workflowEvolution'] as const) {
        if (previous.learning[key] !== next.learning[key]) add('settings', undefined,
            `${next.learning[key] ? '已开启' : '已暂停'}${key === 'autoCapture' ? '偏好记忆' : '经验沉淀'}`);
    }
    return events;
}

function commit(next: ProjectMemoryState): void {
    state = { ...next, evolutionLog: [...next.evolutionLog, ...memoryChanges(state, next)].slice(-300), updatedAt: Date.now() };
    persist();
    emit();
}

export function getProjectMemoryState(): ProjectMemoryState {
    hydrate();
    return state;
}

export function subscribeProjectMemory(listener: () => void): () => void {
    hydrate();
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useProjectMemoryState(): ProjectMemoryState {
    return useSyncExternalStore(subscribeProjectMemory, getProjectMemoryState, getProjectMemoryState);
}

function normalizeBotMemory(value: unknown): ProjectBotMemory | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const raw = value as ProjectBotMemory, owner = text(raw.owner, 200);
    if (owner !== 'team' && !/^(?:bot|group):[^\s:]{1,180}$/.test(owner)) return undefined;
    return { owner, name: text(raw.name, 160), entryId: text(raw.entryId, 180) || undefined,
        topic: text(raw.topic, 48) || undefined, by: text(raw.by, 160) || undefined, source: text(raw.source, 180) || undefined };
}

/** Import the old Bot archive once per entry; current edits and deletion markers remain authoritative. */
export function importProjectBotMemoryItems(items: ProjectMemoryItem[]): void {
    hydrate();
    const known = new Set(state.items.map(item => item.id));
    const incoming = items.map(normalizeItem).filter((item): item is ProjectMemoryItem => !!item?.botMemory
        && !known.has(item.id) && state.deletionMarks[`id:${item.id}`] === undefined && state.deletionMarks[automaticDeletionKey(item)] === undefined);
    if (incoming.length) commit({ ...state, items: [...state.items, ...incoming] });
}

export function setProjectMemoryEnabled(enabled: boolean): void {
    hydrate();
    if (state.enabled === enabled) return;
    commit({ ...state, enabled });
}

export function setProjectMemoryLearning(key: keyof ProjectMemoryState['learning'], enabled: boolean): void {
    hydrate();
    if (state.learning[key] === enabled) return;
    commit({ ...state, learning: { ...state.learning, [key]: enabled } });
}

export function isProjectMemorySessionDisabled(sessionId?: string | null): boolean {
    hydrate();
    const id = text(sessionId, 220);
    return Boolean(id && state.sessionDisabled[id]);
}

export function setProjectMemorySessionDisabled(sessionId: string, disabled: boolean): void {
    hydrate();
    const id = text(sessionId, 220);
    if (!id || Boolean(state.sessionDisabled[id]) === disabled) return;
    const sessionDisabled = { ...state.sessionDisabled };
    if (disabled) sessionDisabled[id] = true;
    else delete sessionDisabled[id];
    commit({ ...state, sessionDisabled });
}

export function getProjectMemoryGraphPositions(identity: string): Record<string, ProjectMemoryGraphPoint> {
    hydrate();
    return state.graphPositions[text(identity, 360)] ?? {};
}

export function setProjectMemoryGraphPositions(
    identity: string,
    positions: Record<string, ProjectMemoryGraphPoint>,
): void {
    hydrate();
    const id = text(identity, 360);
    if (!id) return;
    const normalized = normalizeGraphPositions({ [id]: positions })[id] ?? {};
    commit({ ...state, graphPositions: { ...state.graphPositions, [id]: normalized } });
}

export function getProjectMemoryGraphView(identity: string): ProjectMemoryGraphView | undefined {
    hydrate();
    return state.graphViews[text(identity, 360)];
}

export function setProjectMemoryGraphView(identity: string, view: ProjectMemoryGraphView): void {
    hydrate();
    const id = text(identity, 360);
    if (!id) return;
    const normalized = normalizeGraphViews({ [id]: view })[id];
    if (!normalized) return;
    const previous = state.graphViews[id];
    if (previous && Math.abs(previous.x - normalized.x) < .1
        && Math.abs(previous.y - normalized.y) < .1
        && Math.abs(previous.zoom - normalized.zoom) < .001) return;
    commit({ ...state, graphViews: { ...state.graphViews, [id]: normalized } });
}

export function setProjectMemoryLayout(scope: ProjectMemoryScope, layout: ProjectMemoryLayout): void {
    hydrate();
    if (state.layout[scope] === layout) return;
    commit({ ...state, layout: { ...state.layout, [scope]: layout } });
}

export function upsertProjectMemoryItem(input: {
    id?: string;
    scope: ProjectMemoryScope;
    projectId?: string | null;
    category: ProjectMemoryCategory;
    content: string;
    evidence?: ProjectMemoryEvidence[];
    pinned?: boolean;
    enabled?: boolean;
    origin?: ProjectMemoryItem['origin'];
    originKey?: string;
    markUserEdited?: boolean;
    experience?: ProjectMemoryExperience;
    botMemory?: ProjectBotMemory;
}): ProjectMemoryItem | null {
    hydrate();
    const content = text(input.content);
    if (!content || !ALL_CATEGORIES.has(input.category)) return null;
    if (input.experience !== undefined && !normalizeExperience(input.experience)) return null;
    if (input.botMemory !== undefined && !normalizeBotMemory(input.botMemory)) return null;
    const now = Date.now();
    const projectId = input.scope === 'personal' ? null : projectKey(input.projectId);
    const normalizedContent = content.toLowerCase().replace(/[\s，。；、,.!?！？：:]+/g, '');
    if (input.origin === 'agent' && !input.id) {
        if (state.deletionMarks[automaticDeletionKey({ projectId, category: input.category, content, originKey: input.originKey })] !== undefined) return null;
        if (input.originKey && state.deletionMarks[automaticDeletionKey({ projectId, category: input.category, content })] !== undefined) return null;
        if (state.items.some(item => item.scope === input.scope && item.projectId === projectId && item.status === 'deleted'
            && item.category === input.category && item.content.toLowerCase().replace(/[\s，。；、,.!?！？：:]+/g, '') === normalizedContent)) return null;
    }
    const duplicate = !input.id ? state.items.find((item) => (
        item.scope === input.scope && item.projectId === projectId && item.category === input.category
        && item.botMemory?.owner === input.botMemory?.owner
        && JSON.stringify(item.experience) === JSON.stringify(normalizeExperience(input.experience))
        && item.status !== 'deleted' && item.status !== 'superseded'
        && item.content.toLowerCase().replace(/[\s，。；、,.!?！？：:]+/g, '') === normalizedContent
    )) : undefined;
    const id = text(input.id, 220) || duplicate?.id || createId();
    const index = state.items.findIndex((item) => item.id === id);
    const previous = index >= 0 ? state.items[index] : null;
    if (previous && input.origin === 'agent' && !input.id && (previous.userEdited
        || (previous.content === content && previous.originKey === (input.originKey ?? previous.originKey)
            && evidenceSignature(previous.evidence) === evidenceSignature(normalizeEvidence(input.evidence ?? previous.evidence))))) return previous;
    const item: ProjectMemoryItem = {
        id,
        scope: input.scope,
        projectId,
        category: input.category,
        content,
        evidence: normalizeEvidence(input.evidence ?? previous?.evidence ?? []),
        pinned: input.pinned ?? previous?.pinned ?? false,
        enabled: input.enabled ?? previous?.enabled ?? true,
        status: previous?.status ?? 'active',
        conflictWithIds: previous?.conflictWithIds,
        supersededById: previous?.supersededById,
        deletedAt: previous?.deletedAt,
        restoreUntil: previous?.restoreUntil,
        deletedPreviousStatus: previous?.deletedPreviousStatus,
        deletedPreviousEnabled: previous?.deletedPreviousEnabled,
        origin: input.origin ?? previous?.origin ?? 'manual',
        originKey: text(input.originKey ?? previous?.originKey, 240) || undefined,
        experience: normalizeExperience(input.experience ?? previous?.experience),
        botMemory: normalizeBotMemory(input.botMemory ?? previous?.botMemory),
        userEdited: input.markUserEdited ? true : previous?.userEdited,
        lastUsedAt: previous?.lastUsedAt,
        useCount: previous?.useCount ?? 0,
        expiresAt: previous?.expiresAt,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
    };
    const items = state.items.slice();
    if (index >= 0) items[index] = item;
    else items.push(item);
    commit({ ...state, items });
    return item;
}

export function removeProjectMemoryItem(id: string): boolean {
    return removeProjectMemoryItems([id]) > 0;
}

/** One commit for a selection; audit records retain the original task evidence. */
export function removeProjectMemoryItems(ids: readonly string[]): number {
    hydrate();
    const selected = new Set(ids.map(id => text(id, 220)));
    const now = Date.now();
    let count = 0;
    const items = state.items.map(previous => {
        if (!selected.has(previous.id) || previous.status === 'deleted') return previous;
        count++;
        return {
            ...previous,
            enabled: false,
            status: 'deleted' as const,
            deletedAt: now,
            restoreUntil: now + 30 * 24 * 60 * 60 * 1000,
            deletedPreviousStatus: previous.status ?? 'active',
            deletedPreviousEnabled: previous.enabled,
            updatedAt: now,
        };
    });
    if (!count) return 0;
    // 使用审计是历史事实；记忆进入回收站后仍保留记录供任务历史追溯。
    commit({ ...state, items });
    return count;
}

export function restoreProjectMemoryItem(id: string): boolean {
    hydrate();
    const memoryId = text(id, 220);
    const index = state.items.findIndex((item) => item.id === memoryId);
    if (index < 0) return false;
    const previous = state.items[index];
    if (previous.status !== 'deleted') return false;
    const now = Date.now();
    if (previous.restoreUntil && previous.restoreUntil <= now) {
        governProjectMemoryLifecycle(now);
        return false;
    }
    const restoredStatus = previous.deletedPreviousStatus ?? 'active';
    const items = state.items.slice();
    items[index] = {
        ...previous,
        enabled: previous.deletedPreviousEnabled !== false && restoredStatus !== 'expired',
        status: restoredStatus,
        deletedAt: undefined,
        restoreUntil: undefined,
        deletedPreviousStatus: undefined,
        deletedPreviousEnabled: undefined,
        updatedAt: now,
    };
    commit({ ...state, items });
    return true;
}

export function purgeProjectMemoryItem(id: string): boolean {
    return purgeProjectMemoryItems([id]) > 0;
}

export function purgeProjectMemoryItems(ids: readonly string[]): number {
    hydrate();
    const requestedIds = new Set(ids.map((id) => text(id, 220)));
    const deletedIds = new Set(state.items.filter((item) => requestedIds.has(item.id) && item.status === 'deleted').map((item) => item.id));
    if (!deletedIds.size) return 0;
    const retained = state.items.filter((item) => !deletedIds.has(item.id));
    const existingIds = new Set(retained.map((item) => item.id));
    const items = retained.map((item) => {
        const conflictWithIds = item.conflictWithIds?.filter((cid) => existingIds.has(cid));
        const supersededById = item.supersededById && deletedIds.has(item.supersededById) ? undefined : item.supersededById;
        const conflictChanged = (conflictWithIds?.join('|') || '') !== (item.conflictWithIds?.join('|') || '');
        if (!conflictChanged && supersededById === item.supersededById) return item;
        return {
            ...item,
            conflictWithIds: conflictWithIds?.length ? conflictWithIds : undefined,
            supersededById,
        };
    });
    commit({ ...state, items, deletionMarks: rememberPurgedItems(state.items.filter(item => deletedIds.has(item.id)), Date.now()) });
    return deletedIds.size;
}

/** Repair only missing media references; retain edits, lifecycle and usage history. */
export function repairProjectMemoryEvidence(resolve: (source: ProjectMemoryEvidence) => ProjectMemoryEvidence | undefined): number {
    hydrate();
    let changed = 0;
    const items = state.items.map(item => {
        if (item.status === 'deleted') return item;
        const evidence = normalizeEvidence(item.evidence.map(source => {
            if (source.assetId && source.thumbnailUrl) return source;
            const found = resolve(source);
            return found ? { ...source, assetId: source.assetId || found.assetId, thumbnailUrl: source.thumbnailUrl || found.thumbnailUrl } : source;
        }));
        if (evidenceSignature(evidence) === evidenceSignature(item.evidence)) return item;
        changed++;
        return { ...item, evidence, updatedAt: Date.now() };
    });
    if (changed) commit({ ...state, items });
    return changed;
}

export function removeProjectMemoryEvidence(memoryId: string, evidenceId: string): boolean {
    hydrate();
    const index = state.items.findIndex((item) => item.id === memoryId);
    if (index < 0) return false;
    const evidence = state.items[index].evidence.filter((item) => item.id !== evidenceId);
    if (evidence.length === state.items[index].evidence.length) return false;
    const items = state.items.slice();
    items[index] = { ...items[index], evidence, userEdited: true, updatedAt: Date.now() };
    commit({ ...state, items });
    return true;
}

export function toggleProjectMemoryPinned(id: string): void {
    hydrate();
    const index = state.items.findIndex((item) => item.id === id);
    if (index < 0) return;
    const items = state.items.slice();
    items[index] = { ...items[index], pinned: !items[index].pinned, userEdited: true, updatedAt: Date.now() };
    commit({ ...state, items });
}

export function toggleProjectMemoryItemEnabled(id: string): void {
    hydrate();
    const index = state.items.findIndex((item) => item.id === id);
    if (index < 0 || state.items[index].status === 'deleted' || state.items[index].status === 'superseded') return;
    const items = state.items.slice();
    const enabling = !items[index].enabled;
    items[index] = {
        ...items[index],
        enabled: enabling,
        status: enabling && items[index].status === 'expired' ? 'active' : items[index].status,
        expiresAt: enabling && items[index].status === 'expired' ? undefined : items[index].expiresAt,
        userEdited: true,
        updatedAt: Date.now(),
    };
    commit({ ...state, items });
}

function memoryConflictBase(value: string): string {
    return text(value).toLowerCase()
        .replace(/不要再?|不得|禁止|避免|不能|不需要|必须|始终|一直|以后|请/g, '')
        .replace(/每次|所有时候|任何时候|总是|都要|应当|应该|需要|务必/g, '')
        .replace(/保留|保持|维持|继续使用|继续沿用|沿用/g, '保留')
        .replace(/[^\u4e00-\u9fffa-z0-9]/g, '');
}

function memoryPolarity(value: string): -1 | 1 {
    return /不要再?|不得|禁止|避免|不能|不需要|取消|去掉|移除/.test(value) ? -1 : 1;
}

function memoryBigrams(value: string): Set<string> {
    const result = new Set<string>();
    for (let index = 0; index < value.length - 1; index += 1) result.add(value.slice(index, index + 2));
    return result;
}

function memorySimilarity(a: string, b: string): number {
    if (!a || !b) return 0;
    if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) / Math.max(a.length, b.length);
    const left = memoryBigrams(a);
    const right = memoryBigrams(b);
    const shared = [...left].filter((token) => right.has(token)).length;
    return shared / Math.max(1, new Set([...left, ...right]).size);
}

/** 自动提取只进入候选区；明确确认前不会参与 Agent 检索。重复项会合并证据，冲突项等待用户确认。 */
export function upsertProjectMemoryCandidate(input: {
    scope?: ProjectMemoryScope;
    projectId?: string | null;
    content: string;
    evidence?: ProjectMemoryEvidence[];
    category?: ProjectMemoryCategory;
    originKey?: string;
    experience?: ProjectMemoryExperience;
    botMemory?: ProjectBotMemory;
}): ProjectMemoryItem | null {
    hydrate();
    const content = text(input.content);
    if (!content) return null;
    if (input.experience !== undefined && !normalizeExperience(input.experience)) return null;
    if (input.botMemory !== undefined && !normalizeBotMemory(input.botMemory)) return null;
    const scope = input.scope ?? 'project';
    const projectId = scope === 'personal' ? null : projectKey(input.projectId);
    const category = input.category ?? 'rules';
    const originKey = text(input.originKey, 240) || undefined;
    if (state.deletionMarks[automaticDeletionKey({ projectId, category, content, originKey })] !== undefined) return null;
    // A refresh of automatic sources must not resurrect a user's deleted candidate.
    if (state.items.some(item => item.scope === scope && item.projectId === projectId &&
        item.status === 'deleted' && (originKey ? item.originKey === originKey :
            item.category === category && item.content === content))) return null;
    const base = memoryConflictBase(content);
    const polarity = memoryPolarity(content);
    const experience = normalizeExperience(input.experience);
    const scoped = state.items.filter((item) => item.scope === scope
        && item.projectId === projectId
        && item.botMemory?.owner === input.botMemory?.owner
        && (item.experience?.projectId ?? '') === (experience?.projectId ?? '')
        && item.status !== 'deleted'
        && item.status !== 'superseded'
        && item.status !== 'expired');
    const sameOrigin = originKey ? state.items.find(item => item.scope === scope && item.projectId === projectId
        && item.botMemory?.owner === input.botMemory?.owner
        && item.originKey === originKey && ['active', 'candidate', 'conflict'].includes(item.status ?? 'active')) : undefined;
    if (sameOrigin) {
        if (sameOrigin.userEdited && sameOrigin.status === 'active' && !experience) return sameOrigin;
        const mergedEvidence = normalizeEvidence([...sameOrigin.evidence, ...(input.evidence ?? [])]);
        const mergedExperience = experience ? { ...(sameOrigin.experience ?? experience), signals: [...new Set([...(sameOrigin.experience?.signals ?? []), ...experience.signals])].slice(-24) } : sameOrigin.experience;
        const nextContent = sameOrigin.userEdited ? sameOrigin.content : content;
        if (sameOrigin.category === category && sameOrigin.content === nextContent &&
            evidenceSignature(mergedEvidence) === evidenceSignature(sameOrigin.evidence) && JSON.stringify(mergedExperience) === JSON.stringify(sameOrigin.experience)) return sameOrigin;
        const items = state.items.map((item) => item.id === sameOrigin.id
            ? {
                ...item,
                category,
                content: nextContent,
                evidence: mergedEvidence,
                experience: mergedExperience,
                status: item.status === 'active' ? 'active' as const : 'candidate' as const,
                expiresAt: item.status === 'active' ? undefined : Date.now() + 30 * 24 * 60 * 60 * 1000,
                updatedAt: Date.now(),
            }
            : item);
        commit({ ...state, items });
        return items.find((item) => item.id === sameOrigin.id) ?? sameOrigin;
    }
    const duplicate = !experience && scoped.find((item) => (
        !item.experience &&
        item.category === category
        &&
        memoryPolarity(item.content) === polarity
        && memorySimilarity(base, memoryConflictBase(item.content)) >= .78
    ));
    if (duplicate) {
        const mergedEvidence = normalizeEvidence([...duplicate.evidence, ...(input.evidence ?? [])]);
        if (evidenceSignature(mergedEvidence) !== evidenceSignature(duplicate.evidence)) {
            const items = state.items.map((item) => item.id === duplicate.id
                ? { ...item, evidence: mergedEvidence, updatedAt: Date.now() }
                : item);
            commit({ ...state, items });
            return items.find((item) => item.id === duplicate.id) ?? duplicate;
        }
        return duplicate;
    }
    const conflicts = category === 'rules' ? scoped.filter((item) => {
        if (item.category !== 'rules') return false;
        if ((item.status ?? 'active') !== 'active') return false;
        const otherPolarity = memoryPolarity(item.content);
        return polarity !== otherPolarity && memorySimilarity(base, memoryConflictBase(item.content)) >= .48;
    }) : [];
    const now = Date.now();
    const candidate: ProjectMemoryItem = {
        id: createId('candidate'),
        scope,
        projectId,
        category,
        content,
        evidence: normalizeEvidence(input.evidence),
        pinned: false,
        enabled: true,
        status: conflicts.length ? 'conflict' : 'candidate',
        conflictWithIds: conflicts.map((item) => item.id),
        origin: 'agent',
        originKey,
        experience,
        botMemory: normalizeBotMemory(input.botMemory),
        userEdited: false,
        useCount: 0,
        expiresAt: now + 30 * 24 * 60 * 60 * 1000,
        createdAt: now,
        updatedAt: now,
    };
    commit({ ...state, items: [...state.items, candidate] });
    return candidate;
}

export function confirmProjectMemoryCandidate(id: string): void {
    hydrate();
    const candidate = state.items.find((item) => item.id === id);
    if (!candidate || (candidate.status !== 'candidate' && candidate.status !== 'conflict')) return;
    const conflicts = new Set(candidate.conflictWithIds ?? []);
    const now = Date.now();
    const items = state.items.map((item) => {
        if (item.id === id) return {
            ...item,
            status: 'active' as const,
            conflictWithIds: undefined,
            supersededById: undefined,
            expiresAt: undefined,
            userEdited: true,
            updatedAt: now,
        };
        if (conflicts.has(item.id)) return {
            ...item,
            enabled: false,
            status: 'superseded' as const,
            supersededById: id,
            userEdited: true,
            updatedAt: now,
        };
        return item;
    });
    commit({ ...state, items });
}

export function dismissProjectMemoryCandidate(id: string): void {
    hydrate();
    const item = state.items.find((candidate) => candidate.id === id);
    if (!item || (item.status !== 'candidate' && item.status !== 'conflict' && item.status !== 'expired')) return;
    removeProjectMemoryItem(id);
}

function evidenceSignature(evidence: ProjectMemoryEvidence[]): string {
    return evidence
        .map((item) => `${item.type}:${item.sessionId || ''}:${item.sourceId}:${item.label}:${item.thumbnailUrl || ''}:${item.assetId || ''}`)
        .sort()
        .join('|');
}

function upsertAgentSeed(items: ProjectMemoryItem[], input: {
    projectId: string;
    category: ProjectMemoryProjectCategory;
    content: string;
    originKey: string;
    evidence?: ProjectMemoryEvidence[];
    updatedAt?: number;
}): boolean {
    const content = text(input.content);
    if (!content) return false;
    if (state.deletionMarks[automaticDeletionKey(input)] !== undefined) return false;
    const index = items.findIndex((item) => item.originKey === input.originKey && item.projectId === input.projectId);
    const previous = index >= 0 ? items[index] : null;
    if (previous?.userEdited || previous?.status === 'deleted' || previous?.status === 'superseded') return false;
    const evidence = normalizeEvidence(input.evidence);
    if (previous && previous.content === content && evidenceSignature(previous.evidence) === evidenceSignature(evidence)) return false;
    const now = Number.isFinite(input.updatedAt) ? Number(input.updatedAt) : Date.now();
    const next: ProjectMemoryItem = {
        id: previous?.id ?? `agent-${input.projectId}-${input.category}-${input.originKey.split(':').pop()}`,
        scope: 'project',
        projectId: input.projectId,
        category: input.category,
        content,
        evidence,
        pinned: previous?.pinned ?? false,
        enabled: previous?.enabled ?? true,
        status: previous?.status ?? 'active',
        conflictWithIds: previous?.conflictWithIds,
        origin: 'agent',
        originKey: input.originKey,
        userEdited: false,
        lastUsedAt: previous?.lastUsedAt,
        useCount: previous?.useCount ?? 0,
        expiresAt: previous?.expiresAt,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
    };
    if (index >= 0) items[index] = next;
    else items.push(next);
    return true;
}

function contextValue(contextLog: string | undefined, key: string): string {
    const prefix = new RegExp(`^-\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[：:]\\s*`);
    const line = String(contextLog || '').split(/\r?\n/).find((candidate) => prefix.test(candidate.trim()));
    return line ? text(line.trim().replace(prefix, ''), 500) : '';
}

export function seedProjectMemoryFromAgent(input: {
    projectId?: string | null;
    projectName?: string;
    project?: ChatAgentCreativeProject | null;
    contextLog?: string;
    /** 来自聊天、生产运行、历史产物与 Recipe 的可跳转证据。 */
    evidence?: ProjectMemoryEvidence[];
}): number {
    hydrate();
    const id = projectKey(input.projectId);
    const project = input.project;
    const linkedEvidence = normalizeEvidence(input.evidence);
    if (!project && !text(input.contextLog) && linkedEvidence.length === 0) return 0;
    const items = state.items.slice();
    let changed = 0;
    const evidenceForRefs = (project?.styleBible.referenceNodeIds ?? []).map((sourceId) => ({
        id: `evidence-node-${sourceId}`,
        type: 'canvas_node' as const,
        sourceId,
        label: '画布参考素材',
    }));
    const projectLabel = text(project?.name || input.projectName);
    const style = project?.styleBible;
    const brandParts = [
        projectLabel && projectLabel !== '未命名项目' ? `当前项目是“${projectLabel}”。` : '',
        style?.summary ? `创意方向：${text(style.summary, 320)}。` : '',
        style?.visualLanguage ? `视觉语言：${text(style.visualLanguage, 320)}。` : '',
        style?.palette ? `色彩：${text(style.palette, 240)}。` : '',
    ].filter(Boolean);
    if (upsertAgentSeed(items, {
        projectId: id,
        category: 'brand',
        content: brandParts.join(' '),
        originKey: `agent:${id}:brand`,
        evidence: evidenceForRefs,
        updatedAt: project?.updatedAt,
    })) changed += 1;

    const phaseLabel: Record<string, string> = {
        draft: '规划中', awaiting_approval: '等待确认', producing: '制作中', review: '待验收', completed: '已完成',
    };
    const activeTasks = (project?.tasks ?? []).filter((task) => task.status !== 'completed').slice(0, 4);
    const progressParts = [
        project?.goal ? `当前目标：${text(project.goal, 420)}。` : '',
        project?.phase ? `项目阶段：${phaseLabel[project.phase] || project.phase}。` : '',
        activeTasks.length ? `待推进：${activeTasks.map((task) => text(task.title, 90)).join('、')}。` : '',
        contextValue(input.contextLog, '最近成品') ? `最近成品：${contextValue(input.contextLog, '最近成品')}。` : '',
    ].filter(Boolean);
    if (upsertAgentSeed(items, {
        projectId: id,
        category: 'progress',
        content: progressParts.join(' '),
        originKey: `agent:${id}:progress`,
        updatedAt: project?.updatedAt,
    })) changed += 1;

    const confirmed = contextValue(input.contextLog, '已确认');
    const rulesParts = [
        style?.mustKeep?.length ? `必须保留：${style.mustKeep.map((item) => text(item, 160)).join('、')}。` : '',
        style?.avoid?.length ? `必须避免：${style.avoid.map((item) => text(item, 160)).join('、')}。` : '',
        confirmed ? `用户已确认：${confirmed}。` : '',
    ].filter(Boolean);
    if (upsertAgentSeed(items, {
        projectId: id,
        category: 'rules',
        content: rulesParts.join(' '),
        originKey: `agent:${id}:rules`,
        evidence: evidenceForRefs,
        updatedAt: project?.updatedAt,
    })) changed += 1;

    for (const sourceId of project?.styleBible.referenceNodeIds ?? []) {
        if (upsertAgentSeed(items, {
            projectId: id,
            category: 'assets',
            content: `画布节点“${sourceId}”是当前项目已采用的参考素材。`,
            originKey: `agent:${id}:asset:${sourceId}`,
            evidence: [{ id: `evidence-node-${sourceId}`, type: 'canvas_node', sourceId, label: '画布参考素材' }],
            updatedAt: project?.updatedAt,
        })) changed += 1;
    }

    const evidenceCategory: Partial<Record<ProjectMemoryEvidenceType, ProjectMemoryProjectCategory>> = {
        chat: 'progress',
        production_run: 'progress',
        history: 'assets',
        recipe: 'progress',
    };
    const evidenceText: Partial<Record<ProjectMemoryEvidenceType, (label: string) => string>> = {
        chat: (label) => `对话“${label}”记录了这个项目的需求、判断与 Agent 决策。`,
        production_run: (label) => `生产任务“${label}”是这个项目的执行记录，可直接回到任务查看步骤。`,
        history: (label) => `历史产物“${label}”是这个项目已经生成的视觉证据。`,
        recipe: (label) => `生产模板“${label}”是这个项目可继续复用的工作流程。`,
    };
    for (const source of linkedEvidence) {
        const category = evidenceCategory[source.type];
        const makeContent = evidenceText[source.type];
        if (!category || !makeContent) continue;
        const isFirstChatAttachment = source.type === 'chat'
            && source.id === `evidence-chat-${source.sourceId}-1`;
        if (upsertAgentSeed(items, {
            projectId: id,
            category,
            content: makeContent(source.label),
            // 第一张图沿用旧版 key 以原地修复已存在的记忆；后续附件使用独立 key。
            originKey: `agent:${id}:evidence:${source.type}:${source.sourceId}${source.type === 'chat' && !isFirstChatAttachment ? `:${source.id}` : ''}`,
            evidence: [source],
        })) changed += 1;
    }

    if (changed > 0) commit({ ...state, items });
    return changed;
}

function queryTerms(query: string): string[] {
    const clean = text(query, 800).toLowerCase();
    const terms = clean.match(/[a-z0-9_-]{2,}|[\u4e00-\u9fff]{2,8}/g) ?? [];
    return [...new Set(terms)].slice(0, 24);
}

function cjkBigrams(value: string): string[] {
    const chars = Array.from(value).filter((ch) => /[\u4e00-\u9fff]/.test(ch));
    const grams: string[] = [];
    for (let i = 0; i < chars.length - 1; i += 1) grams.push(`${chars[i]}${chars[i + 1]}`);
    return grams;
}

function relevanceScore(content: string, terms: string[], query: string): number {
    const haystack = content.toLowerCase();
    const termScore = terms.reduce((score, term) => score + (haystack.includes(term) ? 3 : 0), 0);
    if (termScore > 0 || !query) return termScore;
    const queryGrams = new Set(cjkBigrams(query.toLowerCase()));
    if (queryGrams.size === 0) return 0;
    return cjkBigrams(haystack).reduce((score, gram) => score + (queryGrams.has(gram) ? 1 : 0), 0);
}

/** 称呼、纠正和已固定的个人记忆是站立指令，不按关键词挤出检索窗口。 */
function isStandingPersonalMemory(item: ProjectMemoryItem): boolean {
    return item.scope === 'personal' && !item.experience && (item.category === 'user' || item.category === 'corrections' || item.pinned);
}

/** 将到期候选移出检索，并清理已经不存在的冲突引用。 */
export function governProjectMemoryLifecycle(now = Date.now()): number {
    hydrate();
    let changed = 0;
    const purged: ProjectMemoryItem[] = [];
    const retained = state.items.filter((item) => {
        const purge = item.status === 'deleted' && Boolean(item.restoreUntil && item.restoreUntil <= now);
        if (purge) { changed += 1; purged.push(item); }
        return !purge;
    });
    const existingIds = new Set(retained.map((item) => item.id));
    const items = retained.map((item) => {
        const conflictWithIds = item.conflictWithIds?.filter((id) => existingIds.has(id));
        const expired = Boolean(
            item.expiresAt
            && item.expiresAt <= now
            && (item.status === 'candidate' || item.status === 'conflict'),
        );
        const conflictChanged = (conflictWithIds?.join('|') || '') !== (item.conflictWithIds?.join('|') || '');
        const scrubbedEvidence = normalizeEvidence(item.evidence);
        const evidenceChanged = evidenceSignature(scrubbedEvidence) !== evidenceSignature(item.evidence);
        if (!expired && !conflictChanged && !evidenceChanged) return item;
        changed += 1;
        return {
            ...item,
            evidence: evidenceChanged ? scrubbedEvidence : item.evidence,
            enabled: expired ? false : item.enabled,
            status: expired ? 'expired' as const : item.status,
            conflictWithIds: conflictWithIds?.length ? conflictWithIds : undefined,
            updatedAt: expired || evidenceChanged ? now : item.updatedAt,
        };
    });
    if (changed > 0) commit({ ...state, items, deletionMarks: purged.length ? rememberPurgedItems(purged, now) : state.deletionMarks });
    return changed;
}

export function retrieveProjectMemories(input: {
    projectId?: string | null;
    sessionId?: string | null;
    query?: string;
    limit?: number;
    relevantOnly?: boolean;
    botOwners?: string[];
}): ProjectMemoryItem[] {
    hydrate();
    governProjectMemoryLifecycle();
    if (!state.enabled || isProjectMemorySessionDisabled(input.sessionId)) return [];
    const terms = queryTerms(input.query || '');
    const now = Date.now();
    const candidates = state.items.filter((item) => item.enabled && (item.status ?? 'active') === 'active' && (!item.expiresAt || item.expiresAt > now) && item.scope === 'personal'
        && (!item.botMemory || input.botOwners?.includes(item.botMemory.owner))
        && (!item.experience?.projectId || item.experience.projectId === input.projectId));
    const query = input.query || '';
    const limit = Math.max(1, Math.min(20, input.limit ?? 8));
    const ranked = candidates
        .map((item) => {
            const matches = relevanceScore(item.experience?.task ?? item.content, terms, query);
            const continuing = !!item.experience?.projectId && /^(继续|再来|再做|再试|下一版|下一张|按刚才|按上次)/.test(query.trim());
            const recency = Math.max(0, 1 - (now - item.updatedAt) / (1000 * 60 * 60 * 24 * 90));
            const useBoost = Math.min(3, Math.log2(1 + Math.max(0, item.useCount ?? 0)) * 0.85);
            const usedRecency = item.lastUsedAt ? Math.max(0, 1 - (now - item.lastUsedAt) / (1000 * 60 * 60 * 24 * 14)) : 0;
            const score = matches + (item.pinned ? 4 : 0) + (item.experience?.kind === 'correction' ? 6 : item.experience ? 3 : 0) + recency + useBoost + usedRecency;
            return { item, score, matches, continuing };
        })
        .filter(row => row.item.experience ? row.matches >= 2 || row.continuing : input.relevantOnly === false || !query || row.matches > 0 || isStandingPersonalMemory(row.item))
        .sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt)
        .map(({ item }) => item);
    const standing = candidates
        .filter(isStandingPersonalMemory)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
        .slice(0, 6);
    const standingIds = new Set(standing.map((item) => item.id));
    const rest = ranked.filter((item) => !standingIds.has(item.id)).slice(0, Math.max(0, limit - standing.length));
    return [...standing, ...rest];
}

export function recordProjectMemoryUsage(input: {
    items: ProjectMemoryItem[];
    projectId?: string | null;
    query?: string;
    agent: 'canvas' | 'local-skill';
    runId?: string;
    reason?: string;
}): ProjectMemoryUsageRecord[] {
    hydrate();
    if (!input.items.length) return [];
    const usedAt = Date.now();
    const knownIds = new Set(state.items.map((item) => item.id));
    const alreadyUsed = new Set(
        input.runId
            ? state.usageRecords
                .filter((record) => record.runId === input.runId)
                .map((record) => record.memoryId)
            : [],
    );
    const selected = input.items.filter((item, index, all) => (
        knownIds.has(item.id)
        && !alreadyUsed.has(item.id)
        && all.findIndex((candidate) => candidate.id === item.id) === index
    ));
    if (!selected.length) return [];
    const wanted = new Set(selected.map((item) => item.id));
    const items = state.items.map((item) => wanted.has(item.id)
        ? { ...item, lastUsedAt: usedAt, useCount: (item.useCount ?? 0) + 1 }
        : item);
    const records = selected.map((item, index): ProjectMemoryUsageRecord => ({
        id: `usage-${usedAt}-${index}-${item.id}`,
        memoryId: item.id,
        projectId: input.projectId ? projectKey(input.projectId) : item.projectId,
        agent: input.agent,
        runId: text(input.runId, 220) || undefined,
        query: text(input.query, 800) || undefined,
        reason: text(input.reason, 500) || undefined,
        memoryContent: item.content,
        usedAt,
    }));
    commit({ ...state, items, usageRecords: [...state.usageRecords, ...records].slice(-500) });
    void projectMemorySqliteRecordUsage(records.map((record) => ({
        id: record.id,
        memoryId: record.memoryId,
        projectId: record.projectId,
        agent: record.agent,
        runId: record.runId,
        query: record.query,
        usedAt: record.usedAt,
    })));
    return records;
}

export function listProjectMemoryUsage(input: {
    runId?: string;
    memoryId?: string;
    projectId?: string | null;
    limit?: number;
} = {}): ProjectMemoryUsageRecord[] {
    hydrate();
    const runId = text(input.runId, 220);
    const memoryId = text(input.memoryId, 220);
    const projectId = input.projectId === undefined ? '' : projectKey(input.projectId);
    return state.usageRecords
        .filter((record) => (!runId || record.runId === runId)
            && (!memoryId || record.memoryId === memoryId)
            && (!projectId || record.projectId === projectId))
        .sort((a, b) => b.usedAt - a.usedAt)
        .slice(0, Math.max(1, Math.min(500, input.limit ?? 100)));
}

function formatMemoryPromptLine(
    item: ProjectMemoryItem,
    categoryLabels: Map<string, string>,
): string {
    const experience = item.experience;
    const context = experience ? `｜${experience.kind === 'correction' ? '纠正经验' : experience.kind === 'approved' ? '用户认可' : '流程建议'}｜适用：${experience.task}｜${experience.projectId ? '仅当前画布' : '相似创作'}｜${experience.signals.length} 次反馈` : '';
    return `- [memoryId=${item.id}｜${item.scope === 'project' ? '项目' : '个人'} / ${categoryLabels.get(item.category) || item.category}${context}] ${item.content}`;
}

export type ProjectMemoryPromptParts = {
    standing: string;
    related: string;
    usageHint: string;
};

export function buildProjectMemoryPromptParts(input: {
    projectId?: string | null;
    sessionId?: string | null;
    query?: string;
    limit?: number;
    relevantOnly?: boolean;
    botOwners?: string[];
}, options?: { includeUsageTool?: boolean }): ProjectMemoryPromptParts {
    const empty: ProjectMemoryPromptParts = { standing: '', related: '', usageHint: '' };
    const items = retrieveProjectMemories(input);
    if (!items.length) return empty;
    const categoryLabels = new Map<string, string>([
        ...PROJECT_MEMORY_CATEGORIES.map((item) => [item.id, item.label] as const),
        ...PERSONAL_MEMORY_CATEGORIES.map((item) => [item.id, item.label] as const),
    ]);
    const standingItems = items.filter(isStandingPersonalMemory);
    const relatedItems = items.filter((item) => !isStandingPersonalMemory(item));
    const standing = standingItems.length
        ? [
            '【个人身份与长期偏好｜必须遵守】',
            '这些来自个人记忆里的「用户 / 纠正」等长期约定，包括身份、称呼、偏好和背景。用户问起相关问题时按记忆执行，不要再询问已经写明的内容。当前用户的明确要求与画布真实状态始终优先于旧记忆，有冲突时按本轮要求执行。',
            ...standingItems.map((item) => formatMemoryPromptLine(item, categoryLabels)),
        ].join('\n')
        : '';
    const related = relatedItems.length
        ? [
            '【相关个人记忆｜按任务取回】',
            '以下内容来自用户可见、可编辑的个人记忆；仅在与当前任务相关时使用。当前用户要求和画布真实状态仍具有更高优先级。复述记忆时只复述条目明确写出的事实，不把本轮创作建议或推断说成记住的偏好。未查看来源图片时，不猜测其中的画风、材质、构图或角色细节；需要时明确说明还需核对原图。',
            ...(relatedItems.some(item => item.experience) ? ['创作前先检查适用的纠正经验，把已确认的做法落实到本轮提示词、参考职责或交付检查中；不必让用户重复交代。仅复用反馈中明确认可的部分，不能据此照搬旧提示词、旧素材、模型或画面比例。反馈不代表成品已经通过质量验证。'] : []),
            ...relatedItems.map((item) => formatMemoryPromptLine(item, categoryLabels)),
        ].join('\n')
        : '';
    const usageHint =
        options?.includeUsageTool === false
            ? ''
            : '只有当你的判断或操作实际采用某条记忆时，才调用 report_memory_usage 上报对应 memoryId；仅被检索或注入不算使用。';
    return { standing, related, usageHint };
}

export function buildProjectMemoryPrompt(input: {
    projectId?: string | null;
    sessionId?: string | null;
    query?: string;
    limit?: number;
}): string {
    const parts = buildProjectMemoryPromptParts(input, { includeUsageTool: true });
    return joinPromptBlocks([parts.standing, parts.related, parts.usageHint]);
}

export function resetProjectMemoryStoreForTests(next?: Partial<ProjectMemoryState>): void {
    hydrated = true;
    sqliteHydrateStarted = true;
    sqliteHydration = null;
    pendingSqliteState = null;
    pendingMirrorState = null;
    state = normalizeState({ ...emptyState(), ...next });
    emit();
}
