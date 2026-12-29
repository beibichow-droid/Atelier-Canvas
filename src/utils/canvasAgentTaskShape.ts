/**
 * Qiaodoumayi-style send-create: the gen-image card appears in the same turn as dispatch.
 * Free-canvas spacing is regime A from the canvas-patch capture:
 *   x(n+1) = x(n) + w(n) + 32, y unchanged.
 * Pitch for a 1024 card is 1056. Display cards use the same gap, actual width.
 * Parallel-index grids here are only a planner. Live send uses committed
 * node width via auto-layout so 16:9 posters do not share a 250px pitch.
 */

export type CanvasAgentTaskSource = {
    id?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
};

export type CanvasAgentTaskShapePlan = {
    coverImageUrl: string;
    x?: number;
    y?: number;
    sourceNodeId?: string;
    taskText: string;
};

/** Horizontal clearance between agent-placed cards; 32 left the canvas too crowded. */
export const ELEMENT_X_GAP = 64;
/** Vertical clearance between rows; includes room for the title row above each card. */
export const ELEMENT_Y_GAP = 120;
/** 一行最多 5 张，第 6 张换到下一行。 */
export const AGENT_GEN_ROW_CAPACITY = 5;

const MALFORMED_PERCENT_ENCODING = /%(?![0-9A-Fa-f]{2})/;

export function pickCanvasAgentTaskCoverUrl(urls: readonly string[]): string {
    for (const raw of urls) {
        const url = String(raw || '').trim();
        if (!url || MALFORMED_PERCENT_ENCODING.test(url)) continue;
        if (/^https?:\/\//i.test(url) || url.startsWith('data:image/')) return url;
    }
    return '';
}

/** Page-level chain: 5 cards per row, then wrap. */
export function planCanvasAgentParallelPlacement(input: {
    origin: { x: number; y: number };
    cell: { width: number; height: number };
    index: number;
    gap?: number;
    rowCapacity?: number;
}): { x: number; y: number } {
    const gap = Number.isFinite(input.gap) ? Math.max(0, Number(input.gap)) : ELEMENT_X_GAP;
    const index = Math.max(0, Math.floor(Number(input.index) || 0));
    const cap = Math.max(1, Math.floor(Number(input.rowCapacity) || AGENT_GEN_ROW_CAPACITY));
    const col = index % cap;
    const row = Math.floor(index / cap);
    return {
        x: input.origin.x + col * (input.cell.width + gap),
        y: input.origin.y + row * (input.cell.height + ELEMENT_Y_GAP),
    };
}

/** Place the new card beside the source, like Qiaodoumayi createTaskShape. */
export function planCanvasAgentTaskShape(input: {
    referenceUrls: readonly string[];
    source?: CanvasAgentTaskSource;
    origin?: { x: number; y: number };
    parallelIndex?: number;
    taskText?: string;
    cell?: { width: number; height: number };
}): CanvasAgentTaskShapePlan {
    const coverImageUrl = pickCanvasAgentTaskCoverUrl(input.referenceUrls);
    const source = input.source;
    const width = Number(input.cell?.width) > 0 ? Number(input.cell?.width) : 250;
    const height = Number(input.cell?.height) > 0 ? Number(input.cell?.height) : 250;
    const index = Math.max(0, Number(input.parallelIndex) || 0);
    const plan: CanvasAgentTaskShapePlan = {
        coverImageUrl,
        taskText: input.taskText || '生成中',
        sourceNodeId: source?.id,
    };
    const sourceWidth = Number(source?.width) > 0 ? Number(source?.width) : width;
    const origin = typeof source?.x === 'number' && typeof source?.y === 'number'
        ? { x: source.x + sourceWidth + ELEMENT_X_GAP, y: source.y }
        : input.origin && typeof input.origin.x === 'number' && typeof input.origin.y === 'number'
            ? input.origin
            : null;
    if (origin) {
        const placed = planCanvasAgentParallelPlacement({
            origin,
            cell: { width, height },
            index,
        });
        plan.x = placed.x;
        plan.y = placed.y;
    }
    return plan;
}
