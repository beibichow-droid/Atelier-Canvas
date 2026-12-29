export const CONNECTION_LINE_COLOR_DEFAULT_DARK = '#ffffff';
export const CONNECTION_LINE_COLOR_DEFAULT_LIGHT = '#18181b';

export const CONNECTION_LINE_COLOR_PRESETS_DARK = [
    '#ffffff',
    '#d4d4d8',
    '#a1a1aa',
    '#3b82f6',
    '#a855f7',
    '#22c55e',
] as const;

export const CONNECTION_LINE_COLOR_PRESETS_LIGHT = [
    '#18181b',
    '#3f3f46',
    '#71717a',
    '#2563eb',
    '#7c3aed',
    '#16a34a',
] as const;

export const CONNECTION_LINE_COLOR_RECENT_KEY_DARK = 'qiaodoumayi_connection_line_recent_colors_dark';
export const CONNECTION_LINE_COLOR_RECENT_KEY_LIGHT = 'qiaodoumayi_connection_line_recent_colors_light';

/** 对齐 TapNow 实测：未选中连线也是 rgba(255,255,255,0.565)，即 `#ffffff90` */
export const CONNECTION_LINE_COLOR_IDLE_ALPHA_HEX = '90';
/** 与 qiaodomayi `#ffffff90` 一致：144/255 ≈ 0.565 */
export const CONNECTION_LINE_COLOR_ACTIVE_ALPHA_HEX = '90';

export function normalizeConnectionLineColor(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const match = /^#([0-9a-f]{6})$/i.exec(value.trim());
    return match ? `#${match[1].toLowerCase()}` : null;
}

export function resolveConnectionLineColor(isDark: boolean, stored?: string | null): string {
    return (
        normalizeConnectionLineColor(stored) ??
        (isDark ? CONNECTION_LINE_COLOR_DEFAULT_DARK : CONNECTION_LINE_COLOR_DEFAULT_LIGHT)
    );
}

export function connectionLineStrokeColor(
    isDark: boolean,
    state: 'idle' | 'active' | 'selected',
    baseHex?: string | null,
): string {
    const base = resolveConnectionLineColor(isDark, baseHex);
    if (state === 'selected') return base;
    if (state === 'active') return `${base}${CONNECTION_LINE_COLOR_ACTIVE_ALPHA_HEX}`;
    return `${base}${CONNECTION_LINE_COLOR_IDLE_ALPHA_HEX}`;
}
