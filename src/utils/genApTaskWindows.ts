import type { CanvasNode, Connection } from '../types';
import { computeInheritedDuplicateNames } from './nodeCopyNaming';
import { prepareNodeForDuplicate } from './nodeDuplicate';
import { upgradeOssUrlToOriginalForGenApi } from './genNodeOutputUrl';

/** 与整理「水平排列」同一间隙，两窗口并排时中间留出拉线「+」 */
export const AP_TASK_WINDOW_GAP = 42;

const AP_WINDOW_COUNTS = new Set([2, 4, 9]);

export function resolveApTaskWindowCount(raw: unknown): number {
    const n = Math.trunc(Number(raw));
    return AP_WINDOW_COUNTS.has(n) ? n : 1;
}

/** 2 横排（图二）；4 → 2×2；9 → 3×3。index 0 为当前节点，左上起从左到右、从上到下 */
export function resolveApTaskWindowCols(count: number): number {
    if (count <= 1) return 1;
    if (count <= 2) return count;
    if (count <= 4) return 2;
    return 3;
}

export function computeApTaskWindowOrigin(
    source: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>,
    index: number,
    count: number,
    gap = AP_TASK_WINDOW_GAP,
): { x: number; y: number } {
    const width = Number(source.width) > 0 ? Number(source.width) : 260;
    const height = Number(source.height) > 0 ? Number(source.height) : 200;
    const cols = resolveApTaskWindowCols(count);
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
        x: source.x + col * (width + gap),
        y: source.y + row * (height + gap),
    };
}

export function copyInboundConnectionsToNode(
    connections: Connection[],
    sourceId: string,
    targetId: string,
    generateId: () => string,
): Connection[] {
    const out: Connection[] = [];
    for (const conn of connections) {
        if (conn.to !== sourceId || conn.from === targetId) continue;
        out.push({
            ...conn,
            id: generateId(),
            to: targetId,
        });
    }
    return out;
}

function uniqUrls(urls: unknown[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of urls) {
        const url = String(raw || '').trim();
        if (!url || url === 'undefined' || url === 'null' || seen.has(url)) continue;
        const original = upgradeOssUrlToOriginalForGenApi(url) || url;
        if (seen.has(original)) continue;
        seen.add(url);
        seen.add(original);
        out.push(original);
    }
    return out;
}

export function buildApTaskWindowFanout(params: {
    source: CanvasNode;
    windowCount: number;
    nodes: CanvasNode[];
    connections: Connection[];
    generateId: () => string;
    prompt?: string;
    /** 源节点已解析的上游图（连线 + 参考条）。generate 读连线时 state 可能还没跟上，必须写进 settings */
    referenceImages?: string[];
}): { clones: CanvasNode[]; connections: Connection[] } {
    const count = resolveApTaskWindowCount(params.windowCount);
    if (count <= 1) return { clones: [], connections: [] };

    const referenceImages = uniqUrls([
        ...(params.referenceImages || []),
        ...(((params.source.settings as Record<string, unknown> | undefined)?.referenceImages as unknown[]) || []),
    ]);
    const inputImageOrder = uniqUrls(
        ((params.source.settings as Record<string, unknown> | undefined)?.inputImageOrder as unknown[]) || [],
    );

    const draftClones: CanvasNode[] = [];
    for (let index = 1; index < count; index++) {
        const origin = computeApTaskWindowOrigin(params.source, index, count);
        const clone = prepareNodeForDuplicate({
            ...params.source,
            id: params.generateId(),
            x: origin.x,
            y: origin.y,
        });
        const settings = {
            ...(clone.settings || {}),
            batchSize: 1,
            batchCount: 1,
            isGenerating: true,
            progress: 0,
            error: null,
            ...(referenceImages.length > 0 ? { referenceImages } : {}),
            ...(inputImageOrder.length > 0 ? { inputImageOrder } : {}),
        };
        draftClones.push({
            ...clone,
            prompt: params.prompt ?? clone.prompt ?? params.source.prompt,
            isGenerating: true,
            errorMsg: undefined,
            settings,
        });
    }

    const names = computeInheritedDuplicateNames(draftClones, params.nodes);
    const clones = draftClones.map((node, i) => ({
        ...node,
        nodeName: names[i] || node.nodeName,
    }));

    const connections = clones.flatMap((clone) =>
        copyInboundConnectionsToNode(
            params.connections,
            params.source.id,
            clone.id,
            params.generateId,
        ),
    );

    return { clones, connections };
}
