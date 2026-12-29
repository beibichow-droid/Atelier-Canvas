/**
 * 工作态连线能量流：亮带宽度与动画周期按弦长缩放，
 * 使短线与长线上的「发丝光」视觉尺度一致（避免长线像粗光束扫过）。
 */

/** 高光核心半宽（世界坐标 px，沿渐变方向） */
const FLOW_HIGHLIGHT_PEAK_HALF_PX = 26;
/** 高光羽化半宽（世界坐标 px） */
const FLOW_HIGHLIGHT_FEATHER_PX = 40;
/** 参考弦长：此长度下一完整循环为 FLOW_BASE_CYCLE_S */
const FLOW_REF_CHORD_PX = 340;
const FLOW_BASE_CYCLE_S = 2.4;
const FLOW_MIN_CYCLE_S = 2.4;
const FLOW_MAX_CYCLE_S = 48;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const toOffsetPct = (fraction: number) => `${(clamp01(fraction) * 100).toFixed(2)}%`;

export type ConnectionFlowGradientStop = {
    offset: string;
    role: 'dim' | 'peak';
};

export type ConnectionFlowGradientSpec = {
    stops: ConnectionFlowGradientStop[];
    cycleDurationSec: number;
};

/**
 * 根据端点弦长生成渐变 stop 与动画周期。
 * objectBoundingBox 渐变下，stop 百分比 × 路径包围盒长度 ≈ 固定像素亮带。
 */
export function getConnectionFlowGradientSpec(chordLength: number): ConnectionFlowGradientSpec {
    const len = Math.max(chordLength, 48);
    const peakHalf = Math.min(0.14, FLOW_HIGHLIGHT_PEAK_HALF_PX / len);
    const feather = Math.min(0.1, FLOW_HIGHLIGHT_FEATHER_PX / len);
    const mid = 0.5;
    const loDim = mid - peakHalf - feather;
    const loPeak = mid - peakHalf;
    const hiPeak = mid + peakHalf;
    const hiDim = mid + peakHalf + feather;

    const stops: ConnectionFlowGradientStop[] = [
        { offset: '0%', role: 'dim' },
        { offset: toOffsetPct(loDim), role: 'dim' },
        { offset: toOffsetPct(loPeak), role: 'peak' },
        { offset: toOffsetPct(hiPeak), role: 'peak' },
        { offset: toOffsetPct(hiDim), role: 'dim' },
        { offset: '100%', role: 'dim' },
    ];

    const rawCycle = FLOW_BASE_CYCLE_S * (len / FLOW_REF_CHORD_PX);
    const cycleDurationSec = Math.min(FLOW_MAX_CYCLE_S, Math.max(FLOW_MIN_CYCLE_S, rawCycle));

    return { stops, cycleDurationSec };
}
