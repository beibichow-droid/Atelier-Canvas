/**
 * 焦点编辑 — magic_item 提示词格式与数据结构
 */

export type FocusEditLevel = 'detail' | 'part' | 'overall';

export const FOCUS_EDIT_LEVEL_LABELS: Record<FocusEditLevel, string> = {
    detail: '细节',
    part: '局部',
    overall: '整体',
};

export type MagicItemPayload = {
    box_2d: [number, number, number, number];
    label_name: string;
    label_desc: string;
    _markId: string;
    nodeId?: string;
    level?: FocusEditLevel;
};

export type FocusEditLevelData = {
    label_name: string;
    label_desc: string;
    box_2d: [number, number, number, number];
};

export type FocusEditAnalysis = {
    _markId: string;
    nodeId: string;
    clickX: number;
    clickY: number;
    activeLevel: FocusEditLevel;
    levels: Record<FocusEditLevel, FocusEditLevelData>;
};

/** @deprecated 使用 FocusEditAnalysis */
export type FocusEditElement = MagicItemPayload;

export type FocusEditPending = {
    genNodeId: string;
    element: MagicItemPayload;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function bboxToBox2d(bbox: { x: number; y: number; width: number; height: number }): [number, number, number, number] {
    return [
        clamp01(bbox.x),
        clamp01(bbox.y),
        clamp01(bbox.x + bbox.width),
        clamp01(bbox.y + bbox.height),
    ];
}

export function box2dToBbox(box: [number, number, number, number]): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const [x1, y1, x2, y2] = box;
    return {
        x: clamp01(x1),
        y: clamp01(y1),
        width: clamp01(Math.max(0, x2 - x1)),
        height: clamp01(Math.max(0, y2 - y1)),
    };
}

export function serializeMagicItem(item: MagicItemPayload): string {
    return `{{magic_item:${JSON.stringify(item)}}}`;
}

export function buildMagicItemFromAnalysis(analysis: FocusEditAnalysis, level?: FocusEditLevel): MagicItemPayload {
    const lv = level || analysis.activeLevel;
    const data = analysis.levels[lv];
    return {
        box_2d: data.box_2d,
        label_name: data.label_name,
        label_desc: data.label_desc,
        _markId: analysis._markId,
        nodeId: analysis.nodeId,
        level: lv,
    };
}

export function buildFocusEditPromptFragment(source: MagicItemPayload, changeText: string, target?: MagicItemPayload): string {
    const trimmed = String(changeText || '').trim();
    let out = `${serializeMagicItem(source)} 改为${trimmed}`;
    if (target) out += ` ${serializeMagicItem(target)}`;
    return out;
}

export function normalizeBox2d(raw: unknown): [number, number, number, number] | null {
    if (!Array.isArray(raw) || raw.length < 4) return null;
    const nums = raw.slice(0, 4).map((v) => Number(v));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const [a, b, c, d] = nums;
    const x1 = clamp01(Math.min(a, c));
    const y1 = clamp01(Math.min(b, d));
    const x2 = clamp01(Math.max(a, c));
    const y2 = clamp01(Math.max(b, d));
    if (x2 - x1 < 0.001 || y2 - y1 < 0.001) return null;
    return [x1, y1, x2, y2];
}

export function getActiveLevelData(analysis: FocusEditAnalysis): FocusEditLevelData {
    return analysis.levels[analysis.activeLevel];
}
