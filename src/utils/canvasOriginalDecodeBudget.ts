/**
 * 画布上同时解码的原图预算。
 * 裁切/擦除等工具必须看像素，始终放行。
 * 只浏览的动图按屏幕边长迟滞，并限制张数和估算字节。
 */

export const CANVAS_ORIGINAL_DECODE_MAX = 12;
export const CANVAS_ORIGINAL_DECODE_BUDGET_BYTES = 256 * 1024 * 1024;
export const CANVAS_ORIGINAL_ENTER_EDGE = 240;
export const CANVAS_ORIGINAL_EXIT_EDGE = 200;

export function canvasOriginalDisplayEdge(
    worldWidth: number,
    worldHeight: number,
    zoom: number,
    devicePixelRatio = 1,
): number {
    const z = zoom > 0 ? zoom : 1;
    const dpr = Math.max(1, Math.min(2, devicePixelRatio || 1));
    return Math.max(worldWidth || 0, worldHeight || 0) * z * dpr;
}

/** 还没读到文件像素时，用节点显示尺寸 × 2 估算解码体积。 */
export function estimateCanvasOriginalBytes(worldWidth: number, worldHeight: number): number {
    return Math.max(1, worldWidth || 1) * 2 * Math.max(1, worldHeight || 1) * 2 * 4;
}

export function decideCanvasOriginalDecode(input: {
    required: boolean;
    admitted: boolean;
    displayEdge: number;
    bytes: number;
    usedCount: number;
    usedBytes: number;
}): boolean {
    if (input.required) return true;
    if (input.admitted) return input.displayEdge >= CANVAS_ORIGINAL_EXIT_EDGE;
    if (input.displayEdge < CANVAS_ORIGINAL_ENTER_EDGE) return false;
    if (input.usedCount >= CANVAS_ORIGINAL_DECODE_MAX) return false;
    if (input.usedBytes > 0 && input.usedBytes + input.bytes > CANVAS_ORIGINAL_DECODE_BUDGET_BYTES) return false;
    return true;
}

type OriginalSlot = { bytes: number; required: boolean };

const slots = new Map<string, OriginalSlot>();
let revision = 0;
const listeners = new Set<() => void>();

function emit(): void {
    revision += 1;
    for (const listener of listeners) listener();
}

export function subscribeCanvasOriginalDecodeBudget(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getCanvasOriginalDecodeBudgetRev(): number {
    return revision;
}

export function resetCanvasOriginalDecodeBudgetForTests(): void {
    slots.clear();
    revision = 0;
}

function evictOneOptional(): boolean {
    for (const [id, slot] of slots) {
        if (slot.required) continue;
        slots.delete(id);
        return true;
    }
    return false;
}

function othersUsage(id: string): { usedCount: number; usedBytes: number } {
    let usedCount = 0;
    let usedBytes = 0;
    for (const [key, slot] of slots) {
        if (key === id) continue;
        usedCount += 1;
        usedBytes += slot.bytes;
    }
    return { usedCount, usedBytes };
}

export function releaseCanvasOriginalDecode(id: string): void {
    if (!slots.delete(id)) return;
    emit();
}

export function retainCanvasOriginalDecode(
    id: string,
    required: boolean,
    displayEdge: number,
    bytes: number,
): boolean {
    let evicted = false;
    if (required && !slots.has(id)) {
        while (slots.size >= CANVAS_ORIGINAL_DECODE_MAX) {
            if (!evictOneOptional()) break;
            evicted = true;
        }
    }
    const { usedCount, usedBytes } = othersUsage(id);
    const allow = decideCanvasOriginalDecode({
        required,
        admitted: slots.has(id),
        displayEdge,
        bytes,
        usedCount,
        usedBytes,
    });
    if (!allow) {
        if (slots.delete(id)) emit();
        return false;
    }
    const previous = slots.get(id);
    slots.set(id, { bytes, required });
    if (evicted || !previous || previous.required !== required) emit();
    return true;
}
