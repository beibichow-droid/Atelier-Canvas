/**
 * 外部触发：文件夹监视、定时 Recipe、失败通知。
 * 不存金额或 Token。
 */

export const PRODUCTION_TRIGGER_LS_KEY = 'qiaodoumayi_production_triggers_v1';

export type ProductionTriggerKind = 'schedule' | 'watch_folder' | 'notify_failure';

export type ProductionTriggerFileKind = 'image' | 'video' | 'audio' | 'text';

export type ProductionTriggerRunStatus = 'running' | 'success' | 'failed' | 'interrupted';

export type ProductionTriggerFileEntry = {
    name: string;
    kind: ProductionTriggerFileKind;
    size?: number;
    modifiedAt?: number;
};

export type ProductionTrigger = {
    id: string;
    kind: ProductionTriggerKind;
    enabled: boolean;
    recipeId?: string;
    folderPath?: string;
    everyMinutes?: number;
    lastFiredAt?: number;
    lastFingerprint?: string;
    pendingFiles?: ProductionTriggerFileEntry[];
    lastImportedFiles?: string[];
    lastError?: string;
    lastRunStatus?: ProductionTriggerRunStatus;
    lastStartedAt?: number;
    lastCompletedAt?: number;
    lastFireKey?: string;
    createdAt: number;
    updatedAt: number;
};

export type ProductionTriggerState = {
    notifyOnFailure: boolean;
    items: ProductionTrigger[];
};

const MAX_TRIGGERS = 24;
const MIN_MINUTES = 5;
const DEFAULT_MINUTES = 30;
const MAX_PENDING_FILES = 80;
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'ogg', 'mov', 'avi', 'mkv', 'flv', 'm4v']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus']);
const TEXT_EXTENSIONS = new Set([
    'md', 'txt', 'json', 'yaml', 'yml', 'csv', 'tsv', 'xml', 'html', 'css',
    'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'rs',
    'go', 'toml', 'ini', 'log', 'sql', 'sh', 'bat', 'ps1', 'prompt', 'srt',
    'vtt', 'markdown', 'rst', 'org', 'tex', 'cfg', 'conf', 'properties',
]);

function text(value: unknown, max = 240): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function fileNameText(value: unknown, max = 320): string {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function createId(prefix: string, now = Date.now()): string {
    return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function finitePositive(value: unknown): number | undefined {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : undefined;
}

function normalizePendingFiles(value: unknown): ProductionTriggerFileEntry[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const seen = new Set<string>();
    const files = value.flatMap((raw): ProductionTriggerFileEntry[] => {
        if (!raw || typeof raw !== 'object') return [];
        const row = raw as Record<string, unknown>;
        const name = fileNameText(row.name);
        const kind = row.kind === 'image' || row.kind === 'video' || row.kind === 'audio' || row.kind === 'text'
            ? row.kind
            : classifyProductionTriggerFile(name);
        const key = name.toLocaleLowerCase();
        if (!name || !kind || seen.has(key)) return [];
        seen.add(key);
        return [{
            name,
            kind,
            size: finitePositive(row.size),
            modifiedAt: finitePositive(row.modifiedAt),
        }];
    }).slice(0, MAX_PENDING_FILES);
    return files.length > 0 ? files : undefined;
}

export function classifyProductionTriggerFile(name: string): ProductionTriggerFileKind | null {
    const base = String(name || '').trim().toLocaleLowerCase();
    const extension = base.includes('.') ? base.split('.').pop() || '' : '';
    if (IMAGE_EXTENSIONS.has(extension)) return 'image';
    if (VIDEO_EXTENSIONS.has(extension)) return 'video';
    if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
    if (TEXT_EXTENSIONS.has(extension)) return 'text';
    return null;
}

export function productionTriggerKindLabel(kind: ProductionTriggerKind): string {
    if (kind === 'schedule') return '定时运行';
    if (kind === 'watch_folder') return '文件夹自动运行';
    return '失败通知';
}

export function clampScheduleMinutes(value: unknown): number {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return DEFAULT_MINUTES;
    return Math.max(MIN_MINUTES, Math.min(24 * 60, n));
}

export function normalizeProductionTrigger(raw: unknown, now = Date.now()): ProductionTrigger | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const kind = row.kind === 'schedule' || row.kind === 'watch_folder' || row.kind === 'notify_failure'
        ? row.kind
        : null;
    if (!kind) return null;
    const id = text(row.id, 80) || createId('trigger', now);
    return {
        id,
        kind,
        enabled: row.enabled !== false,
        recipeId: text(row.recipeId, 80) || undefined,
        folderPath: text(row.folderPath, 400) || undefined,
        everyMinutes: kind === 'schedule' ? clampScheduleMinutes(row.everyMinutes) : undefined,
        lastFiredAt: Number(row.lastFiredAt) > 0 ? Number(row.lastFiredAt) : undefined,
        lastFingerprint: text(row.lastFingerprint, 32_000) || undefined,
        pendingFiles: normalizePendingFiles(row.pendingFiles),
        lastImportedFiles: Array.isArray(row.lastImportedFiles)
            ? row.lastImportedFiles.map((item) => fileNameText(item)).filter(Boolean).slice(0, 8)
            : undefined,
        lastError: text(row.lastError, 240) || undefined,
        lastRunStatus: row.lastRunStatus === 'running'
            || row.lastRunStatus === 'success'
            || row.lastRunStatus === 'failed'
            || row.lastRunStatus === 'interrupted'
            ? row.lastRunStatus
            : undefined,
        lastStartedAt: Number(row.lastStartedAt) > 0 ? Number(row.lastStartedAt) : undefined,
        lastCompletedAt: Number(row.lastCompletedAt) > 0 ? Number(row.lastCompletedAt) : undefined,
        lastFireKey: text(row.lastFireKey, 240) || undefined,
        createdAt: Number(row.createdAt) > 0 ? Number(row.createdAt) : now,
        updatedAt: Number(row.updatedAt) > 0 ? Number(row.updatedAt) : now,
    };
}

export function normalizeProductionTriggerState(raw: unknown, now = Date.now()): ProductionTriggerState {
    if (!raw || typeof raw !== 'object') {
        return { notifyOnFailure: true, items: [] };
    }
    const row = raw as Record<string, unknown>;
    const items = Array.isArray(row.items)
        ? row.items.map((item) => normalizeProductionTrigger(item, now)).filter((item): item is ProductionTrigger => Boolean(item))
        : [];
    return {
        notifyOnFailure: row.notifyOnFailure !== false,
        items: items.slice(0, MAX_TRIGGERS),
    };
}

export function createScheduleTrigger(input: { recipeId: string; everyMinutes?: number }, now = Date.now()): ProductionTrigger {
    return {
        id: createId('schedule', now),
        kind: 'schedule',
        enabled: true,
        recipeId: text(input.recipeId, 80),
        everyMinutes: clampScheduleMinutes(input.everyMinutes),
        lastFiredAt: now,
        createdAt: now,
        updatedAt: now,
    };
}

export function createWatchFolderTrigger(input: { recipeId: string; folderPath: string }, now = Date.now()): ProductionTrigger {
    return {
        id: createId('watch', now),
        kind: 'watch_folder',
        enabled: true,
        recipeId: text(input.recipeId, 80),
        folderPath: text(input.folderPath, 400),
        createdAt: now,
        updatedAt: now,
    };
}

export function folderWatchFingerprint(
    entries: Array<{ name: string; kind: string; size?: number; modifiedAt?: number }>,
): string {
    return JSON.stringify(entries
        .filter((item) => item.kind === 'file' && classifyProductionTriggerFile(item.name))
        .map((item) => ({
            n: fileNameText(item.name),
            s: finitePositive(item.size),
            m: finitePositive(item.modifiedAt),
        }))
        .filter((item) => item.n)
        .sort((a, b) => a.n.localeCompare(b.n))
        .slice(0, MAX_PENDING_FILES));
}

type FingerprintFile = { n: string; s?: number; m?: number };

function parseFolderFingerprint(value?: string): FingerprintFile[] {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value) as unknown;
        if (Array.isArray(parsed)) {
            return parsed.flatMap((raw): FingerprintFile[] => {
                if (!raw || typeof raw !== 'object') return [];
                const row = raw as Record<string, unknown>;
                const name = fileNameText(row.n);
                return name ? [{ n: name, s: finitePositive(row.s), m: finitePositive(row.m) }] : [];
            });
        }
    } catch {
        // v1 used `file:name|file:name`; retain the names during migration.
    }
    return value.split('|').flatMap((part): FingerprintFile[] => {
        if (!part.startsWith('file:')) return [];
        const name = fileNameText(part.slice(5));
        return name ? [{ n: name }] : [];
    });
}

export function changedFolderWatchFiles(
    previousFingerprint: string | undefined,
    entries: ProductionTriggerFileEntry[],
): ProductionTriggerFileEntry[] {
    if (!previousFingerprint) return [];
    const previous = new Map(parseFolderFingerprint(previousFingerprint).map((item) => [item.n.toLocaleLowerCase(), item]));
    return entries.filter((entry) => {
        const before = previous.get(entry.name.toLocaleLowerCase());
        if (!before) return true;
        // Old fingerprints have no metadata. The first migration scan must not enqueue every existing file.
        if (before.s === undefined && before.m === undefined) return false;
        return before.s !== finitePositive(entry.size) || before.m !== finitePositive(entry.modifiedAt);
    });
}

export function mergePendingTriggerFiles(
    current: ProductionTriggerFileEntry[] | undefined,
    added: ProductionTriggerFileEntry[],
    availableNames?: Iterable<string>,
): ProductionTriggerFileEntry[] {
    const available = availableNames ? new Set([...availableNames].map((name) => name.toLocaleLowerCase())) : null;
    const merged = new Map<string, ProductionTriggerFileEntry>();
    for (const item of current || []) {
        if (!available || available.has(item.name.toLocaleLowerCase())) merged.set(item.name.toLocaleLowerCase(), item);
    }
    for (const item of added) merged.set(item.name.toLocaleLowerCase(), item);
    return [...merged.values()].slice(0, MAX_PENDING_FILES);
}

export function shouldFireSchedule(trigger: ProductionTrigger, now = Date.now()): boolean {
    if (trigger.kind !== 'schedule' || !trigger.enabled || !trigger.recipeId) return false;
    const interval = clampScheduleMinutes(trigger.everyMinutes) * 60_000;
    const last = trigger.lastFiredAt || trigger.createdAt || now;
    return now - last >= interval;
}

export function productionTriggerNextRunAt(trigger: ProductionTrigger): number | null {
    if (trigger.kind !== 'schedule' || !trigger.enabled || !trigger.recipeId) return null;
    const base = trigger.lastFiredAt || trigger.createdAt;
    return base + clampScheduleMinutes(trigger.everyMinutes) * 60_000;
}

export function productionTriggerRunStatusLabel(status?: ProductionTriggerRunStatus): string {
    if (status === 'running') return '正在运行';
    if (status === 'success') return '最近成功';
    if (status === 'failed') return '最近失败';
    if (status === 'interrupted') return '上次中断';
    return '尚未运行';
}

export function shouldFireWatchFolder(
    trigger: ProductionTrigger,
    fingerprint: string,
): { fire: boolean; baseline: boolean } {
    if (trigger.kind !== 'watch_folder' || !trigger.enabled || !trigger.recipeId || !trigger.folderPath) {
        return { fire: false, baseline: false };
    }
    if (!trigger.lastFingerprint) return { fire: false, baseline: true };
    return { fire: fingerprint !== trigger.lastFingerprint, baseline: false };
}

export function productionTriggerLimit(): number {
    return MAX_TRIGGERS;
}
