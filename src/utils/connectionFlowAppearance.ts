import { normalizeConnectionLineColor } from './connectionLineColor';

export interface ConnectionFlowSettings {
    startColor: string;
    endColor: string;
    speed: number;
}

// 马和牛图标的暖橙与金棕；底线低亮度，移动光带保留亮芯。
export const CONNECTION_FLOW_DEFAULTS: Readonly<ConnectionFlowSettings> = {
    startColor: '#e89448',
    endColor: '#c59a55',
    speed: 1,
};
export const CONNECTION_FLOW_MAX_ACTIVE = 12;
export const CONNECTION_FLOW_HOVER_DELAY_MS = 200;

export function getConnectionFlowPeakColor(color: string, isDark: boolean): string {
    // 保留自定义色相；亮色背景上压暗亮芯，避免浅色光带融入背景。
    const target = isDark ? 255 : 0;
    const amount = isDark ? 0.7 : 0.35;
    return `#${[1, 3, 5].map(index => {
        const channel = parseInt(color.slice(index, index + 2), 16);
        return Math.round(channel + (target - channel) * amount).toString(16).padStart(2, '0');
    }).join('')}`;
}

export function normalizeConnectionFlowSettings(value: unknown): ConnectionFlowSettings {
    const raw = (value && typeof value === 'object' ? value : {}) as Partial<ConnectionFlowSettings>;
    return {
        startColor: normalizeConnectionLineColor(raw.startColor) ?? CONNECTION_FLOW_DEFAULTS.startColor,
        endColor: normalizeConnectionLineColor(raw.endColor) ?? CONNECTION_FLOW_DEFAULTS.endColor,
        speed: typeof raw.speed === 'number' && Number.isFinite(raw.speed)
            ? Math.max(0.5, Math.min(2, raw.speed)) : 1,
    };
}

/** 光带按屏幕长度夹在 120–312px；整段从线外进入并离开，循环处不跳闪。 */
export function getConnectionFlowSweep(chordLength: number, zoom: number, speed: number) {
    const screenLength = Math.max(1, chordLength * zoom);
    const span = Math.min(312, Math.max(120, screenLength * 0.55)) / screenLength;
    const travel = 1 + span + 72 / screenLength;
    return {
        duration: `${2.6 / speed}s`,
        offsets: [0, 0.18, 0.5, 0.82, 1].map(t => `${-span + t * span};${-span + t * span + travel}`),
    };
}
