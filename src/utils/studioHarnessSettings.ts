import { useSyncExternalStore } from 'react';

export type StudioHarnessSettings = {
    fontSize: number;
    transcriptView: 'compact' | 'standard' | 'detailed' | 'verbose';
    showCode: boolean;
    performanceUsage: 'compact' | 'detailed';
    busySend: 'queue' | 'interrupt';
    sendKey: 'enter' | 'ctrl-enter';
    linkOpening: 'sidebar' | 'external';
    contextWindows: Record<string, number>;
    inputCapabilities: Record<string, { images?: boolean; videos?: boolean }>;
    workspaceParent: string;
};

const KEY = 'qiaodoumayi_studio_harness_settings';
export const DEFAULT_STUDIO_HARNESS_SETTINGS: StudioHarnessSettings = {
    fontSize: 14, transcriptView: 'standard', showCode: true,
    performanceUsage: 'detailed', busySend: 'queue', sendKey: 'enter',
    linkOpening: 'sidebar', contextWindows: {}, inputCapabilities: {}, workspaceParent: '',
};

export function normalizeStudioHarnessSettings(value: unknown): StudioHarnessSettings {
    const row = value && typeof value === 'object' ? value as Partial<StudioHarnessSettings> : {};
    return {
        fontSize: Number.isFinite(row.fontSize) ? Math.min(24, Math.max(12, Math.round(row.fontSize! * 10) / 10)) : 14,
        transcriptView: ['compact', 'standard', 'detailed', 'verbose'].includes(row.transcriptView || '') ? row.transcriptView! : 'standard',
        showCode: row.showCode !== false,
        performanceUsage: row.performanceUsage === 'compact' ? 'compact' : 'detailed',
        busySend: row.busySend === 'interrupt' ? 'interrupt' : 'queue',
        sendKey: row.sendKey === 'ctrl-enter' ? 'ctrl-enter' : 'enter',
        linkOpening: row.linkOpening === 'external' ? 'external' : 'sidebar',
        workspaceParent: typeof row.workspaceParent === 'string' ? row.workspaceParent.trim() : '',
        contextWindows: Object.fromEntries(Object.entries(row.contextWindows || {}).filter(([key, size]) => key.length <= 160 && Number.isSafeInteger(size) && size >= 1024 && size <= 10_000_000)),
        inputCapabilities: Object.fromEntries(Object.entries(row.inputCapabilities || {}).filter(([key, caps]) => key.length <= 160 && caps && typeof caps === 'object').map(([key, caps]) => [key, Object.fromEntries(Object.entries(caps).filter(([field, supported]) => ['images', 'videos'].includes(field) && typeof supported === 'boolean'))])),
    };
}

function load(): StudioHarnessSettings {
    try { return normalizeStudioHarnessSettings(JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch { return { ...DEFAULT_STUDIO_HARNESS_SETTINGS }; }
}

let snapshot = load();
const listeners = new Set<() => void>();
export function getStudioHarnessSettings(): StudioHarnessSettings { return snapshot; }
export function saveStudioHarnessSettings(patch: Partial<StudioHarnessSettings>): void {
    const next = normalizeStudioHarnessSettings({ ...snapshot, ...patch });
    localStorage.setItem(KEY, JSON.stringify(next));
    snapshot = next;
    listeners.forEach(listener => listener());
}
export function useStudioHarnessSettings(): StudioHarnessSettings {
    return useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, getStudioHarnessSettings, () => DEFAULT_STUDIO_HARNESS_SETTINGS);
}
