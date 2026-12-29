/** Fal Nano Banana 系列共用：审核松紧、联网生图 */

export const FAL_SAFETY_TOLERANCE_OPTIONS = ['1', '2', '3', '4', '5', '6'] as const;

export type FalSafetyTolerance = (typeof FAL_SAFETY_TOLERANCE_OPTIONS)[number];

export const FAL_SAFETY_TOLERANCE_LABELS: Record<FalSafetyTolerance, string> = {
    '1': '最严',
    '2': '较严',
    '3': '偏严',
    '4': '默认',
    '5': '较松',
    '6': '最松',
};

/** 1 最严 → 6 最松；非法值回退 4 */
export function resolveFalSafetyTolerance(value: unknown): FalSafetyTolerance {
    const v = String(value ?? '4').trim();
    return (FAL_SAFETY_TOLERANCE_OPTIONS as readonly string[]).includes(v)
        ? (v as FalSafetyTolerance)
        : '4';
}

export function resolveFalEnableWebSearch(value: unknown): boolean {
    return Boolean(value ?? false);
}

export function normalizeFalNanoBananaCommonSettings(settings: Record<string, unknown>): void {
    settings.falSafetyTolerance = resolveFalSafetyTolerance(settings.falSafetyTolerance);
    if (settings.falEnableWebSearch == null) settings.falEnableWebSearch = false;
}
