import { SESSION_PRESETS_CHANGED } from './sessionHarness';

export type StudioHarnessPluginConfig = {
    commandTimeoutMs: number;
    commandOutputChars: number;
    maxRounds: number;
    readConcurrency: number;
    teamEnabled: boolean;
    reviewEnabled: boolean;
    scheduleEnabled: boolean;
    voiceEnabled: boolean;
    subagentEnabled: boolean;
    subagentMaxDepth: number;
    subagentMaxCount: number;
    subagentModel: string;
};

/** 旧默认 24 会在长任务中途停住。读到 24 时升到当前默认，显式设过的其他值保留。 */
export const HARNESS_TURN_ROUNDS = 1000;
const LEGACY_TURN_ROUNDS = 24;

export const DEFAULT_HARNESS_PLUGIN_CONFIG: StudioHarnessPluginConfig = {
    commandTimeoutMs: 120_000, commandOutputChars: 16_000, maxRounds: HARNESS_TURN_ROUNDS, readConcurrency: 3,
    teamEnabled: false, reviewEnabled: false, scheduleEnabled: false, voiceEnabled: true,
    subagentEnabled: false, subagentMaxDepth: 1, subagentMaxCount: 4, subagentModel: '',
};
const KEY = 'qiaodoumayi_studio_harness_plugin_config:';
export function normalizeHarnessPluginConfig(value: unknown): StudioHarnessPluginConfig {
    const row = value && typeof value === 'object' ? value as Partial<StudioHarnessPluginConfig> : {};
    const clamp = (key: keyof StudioHarnessPluginConfig, min: number, max: number) => Number.isFinite(row[key]) ? Math.min(max, Math.max(min, Math.round(Number(row[key])))) : Number(DEFAULT_HARNESS_PLUGIN_CONFIG[key]);
    const storedRounds = Number(row.maxRounds);
    const maxRounds = !Number.isFinite(storedRounds) || storedRounds === LEGACY_TURN_ROUNDS
        ? HARNESS_TURN_ROUNDS
        : Math.min(HARNESS_TURN_ROUNDS, Math.max(1, Math.round(storedRounds)));
    return { commandTimeoutMs: clamp('commandTimeoutMs', 1000, 600_000), commandOutputChars: clamp('commandOutputChars', 1000, 200_000), maxRounds, readConcurrency: clamp('readConcurrency', 1, 8),
        teamEnabled: row.teamEnabled === true, reviewEnabled: row.reviewEnabled === true, scheduleEnabled: row.scheduleEnabled === true, voiceEnabled: row.voiceEnabled !== false,
        subagentEnabled: row.subagentEnabled === true, subagentMaxDepth: clamp('subagentMaxDepth', 0, 4), subagentMaxCount: clamp('subagentMaxCount', 1, 16), subagentModel: typeof row.subagentModel === 'string' ? row.subagentModel.trim().slice(0, 200) : '',
    };
}
export function readHarnessPluginConfig(scope: string): StudioHarnessPluginConfig {
    try { return normalizeHarnessPluginConfig(JSON.parse(localStorage.getItem(KEY + scope) || '{}')); }
    catch { return { ...DEFAULT_HARNESS_PLUGIN_CONFIG }; }
}
export function saveHarnessPluginConfig(scope: string, patch: Partial<StudioHarnessPluginConfig>): void {
    localStorage.setItem(KEY + scope, JSON.stringify(normalizeHarnessPluginConfig({ ...readHarnessPluginConfig(scope), ...patch })));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_PRESETS_CHANGED));
}
