import type { CanvasNode } from '../../types';
import {
    resolveCanvasAgentCreatedNodeSize,
    resolveCanvasAgentSeriesStartY,
} from '../../utils/canvasAgentAutoLayout';
import { ELEMENT_X_GAP, ELEMENT_Y_GAP } from '../../utils/canvasAgentTaskShape';
import type { CanvasAgentPayload } from './canvasAgentActionRuntime';

const MAX_SERIES_ITEMS = 24;
const MAX_SERIES_COLUMNS = 6;
const DEFAULT_NODE_SIZE = 220;
const DEFAULT_GAP_X = ELEMENT_X_GAP;
const DEFAULT_GAP_Y = ELEMENT_Y_GAP;

export interface CanvasAgentImageSeriesPlanItem {
    id: string;
    index: number;
    prompt: string;
    referenceNodeId: string;
    nodeName: string;
    x: number;
    y: number;
    width: number;
    height: number;
    raw: CanvasAgentPayload;
}

export interface CanvasAgentImageSeriesPlan {
    referenceNodeId: string;
    sourceNode?: CanvasNode;
    items: CanvasAgentImageSeriesPlanItem[];
    columns: number;
}

export interface CanvasAgentImageSeriesPolicyRuntime {
    nodes: readonly CanvasNode[];
    generateId: () => string;
    resolveNode: (nodeIdOrName: string) => CanvasNode | undefined;
    getViewportCenter: () => { x: number; y: number };
}

function finiteNumber(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nonNegativeNumber(value: unknown, fallback: number): number {
    return Math.max(0, finiteNumber(value, fallback));
}

function collectSeriesItems(payload: CanvasAgentPayload): CanvasAgentPayload[] {
    const rawItems = Array.isArray(payload.prompts)
        ? payload.prompts
        : Array.isArray(payload.items)
          ? payload.items
          : Array.isArray(payload.variants)
            ? payload.variants
            : Array.isArray(payload.regions)
              ? payload.regions
              : [];
    return rawItems
        .slice(0, MAX_SERIES_ITEMS)
        .map<CanvasAgentPayload>((raw) =>
            raw && typeof raw === 'object' && !Array.isArray(raw)
                ? { ...(raw as CanvasAgentPayload) }
                : { prompt: String(raw || '') },
        )
        .filter((item) => String(item.prompt || item.text || '').trim());
}

function reserveUniqueId(
    rawId: unknown,
    usedIds: Set<string>,
    generateId: () => string,
    index: number,
): string {
    let id = String(rawId || '').trim();
    if (id && !usedIds.has(id)) {
        usedIds.add(id);
        return id;
    }
    for (let attempt = 0; attempt < 100; attempt += 1) {
        id = String(generateId() || '').trim();
        if (id && !usedIds.has(id)) {
            usedIds.add(id);
            return id;
        }
    }
    const base = id || `canvas-agent-series-${index + 1}`;
    let suffix = 1;
    while (usedIds.has(`${base}-${suffix}`)) suffix += 1;
    id = `${base}-${suffix}`;
    usedIds.add(id);
    return id;
}

/**
 * Converts an agent series request into finite world-space geometry. Keeping
 * this independent from React makes the resulting grid stable across batched
 * state commits and prevents output-pixel dimensions from becoming canvas size.
 */
export function prepareCanvasAgentImageSeries(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentImageSeriesPolicyRuntime,
): CanvasAgentImageSeriesPlan | null {
    const referenceNodeId = String(
        payload.referenceNodeId || payload.referenceId || payload.from || '',
    ).trim();
    const rawItems = collectSeriesItems(payload);
    if (!referenceNodeId || rawItems.length === 0) return null;

    const sourceNode = runtime.resolveNode(referenceNodeId);
    const size = resolveCanvasAgentCreatedNodeSize({
        type: 'gen-image',
        defaultWidth: DEFAULT_NODE_SIZE,
        defaultHeight: DEFAULT_NODE_SIZE,
        requestedWidth: typeof payload.width === 'number' ? payload.width : undefined,
        requestedHeight: typeof payload.height === 'number' ? payload.height : undefined,
    });
    const gapX = nonNegativeNumber(payload.gapX, DEFAULT_GAP_X);
    const gapY = nonNegativeNumber(payload.gapY, DEFAULT_GAP_Y);
    const requestedColumns = finiteNumber(
        payload.columns,
        Math.ceil(Math.sqrt(rawItems.length)),
    );
    const columns = Math.max(
        1,
        Math.min(MAX_SERIES_COLUMNS, Math.round(requestedColumns)),
    );
    const center = runtime.getViewportCenter();
    const safeCenter = {
        x: finiteNumber(center.x, 200),
        y: finiteNumber(center.y, 200),
    };
    const sourceX = finiteNumber(sourceNode?.x, safeCenter.x);
    const sourceY = finiteNumber(sourceNode?.y, safeCenter.y);
    const sourceWidth = finiteNumber(sourceNode?.width, size.width);
    const sourceHeight = finiteNumber(sourceNode?.height, size.height);
    const startX = finiteNumber(
        payload.x,
        sourceNode ? sourceX + Math.max(0, sourceWidth) + ELEMENT_X_GAP : safeCenter.x,
    );
    const startY = resolveCanvasAgentSeriesStartY({
        sourceY,
        sourceHeight,
        itemCount: rawItems.length,
        columns,
        nodeHeight: size.height,
        gapY,
        explicitY:
            typeof payload.y === 'number' && Number.isFinite(payload.y)
                ? payload.y
                : undefined,
    });
    const usedIds = new Set(runtime.nodes.map((node) => node.id));
    const items = rawItems.map((item, index) => {
        const id = reserveUniqueId(item.id || item.nodeId, usedIds, runtime.generateId, index);
        const col = index % columns;
        const row = Math.floor(index / columns);
        const referenceId = String(
            item.referenceNodeId ||
                item.characterRefId ||
                item.refId ||
                referenceNodeId,
        ).trim();
        return {
            id,
            index,
            prompt: String(item.prompt || item.text || '').trim(),
            referenceNodeId: referenceId || referenceNodeId,
            nodeName:
                typeof item.nodeName === 'string'
                    ? item.nodeName
                    : typeof item.name === 'string'
                      ? item.name
                      : `变体 ${index + 1}`,
            x: startX + col * (size.width + gapX),
            y: startY + row * (size.height + gapY),
            width: size.width,
            height: size.height,
            raw: item,
        };
    });

    return { referenceNodeId, sourceNode, items, columns };
}
