/** 与 ComfyMaskEditor 内 ERASER_MARK_PALETTE 的 RGB 保持一致 */
export const ERASER_MARK_PRESETS = {
    red: { r: 255, g: 0, b: 0 },
    yellow: { r: 255, g: 220, b: 0 },
    blue: { r: 0, g: 120, b: 255 },
} as const;

export type EraserMarkPresetKey = keyof typeof ERASER_MARK_PRESETS;

export const DEFAULT_ERASER_SAVE_META: { markColorNamesZh: string[] } = { markColorNamesZh: ['红色'] };
