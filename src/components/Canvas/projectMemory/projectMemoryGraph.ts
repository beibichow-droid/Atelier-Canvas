import type { ProjectMemoryCategory, ProjectMemoryItem } from '../../../stores/projectMemoryStore';

export type ProjectMemoryGraphPoint = { x: number; y: number };
export type ProjectMemoryGraphEdge = {
    id: string;
    from: ProjectMemoryGraphPoint;
    to: ProjectMemoryGraphPoint;
    fromKey: string;
    toKey: string;
    category: ProjectMemoryCategory;
    itemId?: string;
};
export type ProjectMemoryGraphPositionOverrides = Record<string, ProjectMemoryGraphPoint>;
export type ProjectMemoryGraphViewportWindow = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};
export type ProjectMemoryEditorAnchor = {
    itemId?: string;
    category: ProjectMemoryCategory;
};
export type ProjectMemoryGraph = {
    center: ProjectMemoryGraphPoint;
    category: Map<ProjectMemoryCategory, ProjectMemoryGraphPoint>;
    memory: Map<string, ProjectMemoryGraphPoint>;
    evidence: Map<string, ProjectMemoryGraphPoint>;
    edges: ProjectMemoryGraphEdge[];
};

export const GRAPH_FULL_RENDER_ITEM_LIMIT = 180;
export const GRAPH_EDGE_FULL_RENDER_LIMIT = 420;
export const GRAPH_VIEWPORT_OVERSCAN_PX = 520;
export const GRAPH_POSITIONS_STORAGE_KEY = 'qiaodoumayi_project_memory_graph_positions_v1';

const CARD_COL_STEP = 264;
const CARD_ROW_STEP = 102;
const EVIDENCE_STEP = 102;
const EVIDENCE_OFFSET_X = 228;
const EVIDENCE_OFFSET_Y = 114;
const BRANCH_GAP = 56;
const ITEM_GAP = 16;
const SCATTER_MAX_ITEMS_PER_ROW = 3;

function itemVerticalSpan(item: ProjectMemoryItem): number {
    return Math.max(CARD_ROW_STEP, item.evidence.length * EVIDENCE_STEP);
}

function itemHorizontalSpan(item: ProjectMemoryItem): number {
    return Math.max(CARD_COL_STEP, item.evidence.length * EVIDENCE_STEP);
}

export function categoryPositions(layout: 'scatter' | 'mindmap', count: number): ProjectMemoryGraphPoint[] {
    if (layout === 'mindmap') {
        return Array.from({ length: count }, (_, index) => ({ x: -220, y: (index - (count - 1) / 2) * 220 }));
    }
    return Array.from({ length: count }, (_, index) => {
        const angle = (-Math.PI / 2) + (Math.PI * 2 * index) / count;
        return { x: Math.cos(angle) * 210, y: Math.sin(angle) * 210 };
    });
}

function placeEvidenceHorizontally(
    item: ProjectMemoryItem,
    itemPoint: ProjectMemoryGraphPoint,
    dirY: number,
    categoryId: ProjectMemoryCategory,
    evidence: Map<string, ProjectMemoryGraphPoint>,
    edges: ProjectMemoryGraphEdge[],
): void {
    const totalW = Math.max(0, (item.evidence.length - 1) * EVIDENCE_STEP);
    item.evidence.forEach((source, evidenceIndex) => {
        const sourcePoint: ProjectMemoryGraphPoint = {
            x: itemPoint.x - totalW / 2 + evidenceIndex * EVIDENCE_STEP,
            y: itemPoint.y + dirY * EVIDENCE_OFFSET_Y,
        };
        const key = `${item.id}:${source.id}`;
        evidence.set(key, sourcePoint);
        edges.push({
            id: `evidence:${key}`,
            from: itemPoint,
            to: sourcePoint,
            fromKey: `memory:${item.id}`,
            toKey: `evidence:${key}`,
            category: categoryId,
            itemId: item.id,
        });
    });
}

function placeEvidenceVertically(
    item: ProjectMemoryItem,
    itemPoint: ProjectMemoryGraphPoint,
    dirX: number,
    categoryId: ProjectMemoryCategory,
    evidence: Map<string, ProjectMemoryGraphPoint>,
    edges: ProjectMemoryGraphEdge[],
): void {
    const totalH = Math.max(0, (item.evidence.length - 1) * EVIDENCE_STEP);
    item.evidence.forEach((source, evidenceIndex) => {
        const sourcePoint: ProjectMemoryGraphPoint = {
            x: itemPoint.x + dirX * EVIDENCE_OFFSET_X,
            y: itemPoint.y - totalH / 2 + evidenceIndex * EVIDENCE_STEP,
        };
        const key = `${item.id}:${source.id}`;
        evidence.set(key, sourcePoint);
        edges.push({
            id: `evidence:${key}`,
            from: itemPoint,
            to: sourcePoint,
            fromKey: `memory:${item.id}`,
            toKey: `evidence:${key}`,
            category: categoryId,
            itemId: item.id,
        });
    });
}

export function buildProjectMemoryGraph(
    layout: 'scatter' | 'mindmap',
    categories: ReadonlyArray<{ id: ProjectMemoryCategory; label: string }>,
    items: ProjectMemoryItem[],
): ProjectMemoryGraph {
    const center = layout === 'mindmap' ? { x: -560, y: 0 } : { x: 0, y: 0 };
    const category = new Map<ProjectMemoryCategory, ProjectMemoryGraphPoint>();
    const memory = new Map<string, ProjectMemoryGraphPoint>();
    const evidence = new Map<string, ProjectMemoryGraphPoint>();
    const edges: ProjectMemoryGraphEdge[] = [];

    if (layout === 'mindmap') {
        const branches = categories.map((definition) => {
            const branchItems = items.filter((item) => item.category === definition.id);
            const spans = branchItems.map(itemVerticalSpan);
            const height = branchItems.length === 0
                ? 110
                : spans.reduce((sum, span) => sum + span, 0) + (branchItems.length - 1) * ITEM_GAP;
            return { definition, branchItems, spans, height };
        });
        const totalHeight = branches.reduce((sum, b) => sum + b.height, 0) + Math.max(0, branches.length - 1) * BRANCH_GAP;
        let cursorY = -totalHeight / 2;

        branches.forEach(({ definition, branchItems, spans, height }) => {
            const categoryPoint = { x: -220, y: cursorY + height / 2 };
            category.set(definition.id, categoryPoint);
            edges.push({
                id: `center:${definition.id}`,
                from: center,
                to: categoryPoint,
                fromKey: 'center',
                toKey: `category:${definition.id}`,
                category: definition.id,
            });
            let itemCursorY = cursorY;
            branchItems.forEach((item, idx) => {
                const span = spans[idx];
                const itemPoint = { x: 140, y: itemCursorY + span / 2 };
                memory.set(item.id, itemPoint);
                edges.push({
                    id: `category:${item.id}`,
                    from: categoryPoint,
                    to: itemPoint,
                    fromKey: `category:${definition.id}`,
                    toKey: `memory:${item.id}`,
                    category: definition.id,
                    itemId: item.id,
                });
                placeEvidenceVertically(item, itemPoint, 1, definition.id, evidence, edges);
                itemCursorY += span + ITEM_GAP;
            });
            cursorY += height + BRANCH_GAP;
        });

        return { center, category, memory, evidence, edges };
    }

    const categoryPoints = categoryPositions('scatter', categories.length);
    categories.forEach((definition, categoryIndex) => {
        const categoryPoint = categoryPoints[categoryIndex];
        category.set(definition.id, categoryPoint);
        edges.push({
            id: `center:${definition.id}`,
            from: center,
            to: categoryPoint,
            fromKey: 'center',
            toKey: `category:${definition.id}`,
            category: definition.id,
        });
        const branchItems = items.filter((item) => item.category === definition.id);
        if (branchItems.length === 0) return;

        const vx = categoryPoint.x - center.x;
        const vy = categoryPoint.y - center.y;
        const length = Math.max(1, Math.hypot(vx, vy));
        const ux = vx / length;
        const uy = vy / length;

        if (Math.abs(ux) >= Math.abs(uy)) {
            // Left / right wings: stack vertically with dynamic evidence clearance.
            const dirX = ux >= 0 ? 1 : -1;
            const spans = branchItems.map(itemVerticalSpan);
            const totalH = spans.reduce((sum, span) => sum + span, 0) + (branchItems.length - 1) * ITEM_GAP;
            let cursorY = categoryPoint.y - totalH / 2;
            const itemX = categoryPoint.x + dirX * 320;
            branchItems.forEach((item, idx) => {
                const span = spans[idx];
                const itemPoint = { x: itemX, y: cursorY + span / 2 };
                memory.set(item.id, itemPoint);
                edges.push({
                    id: `category:${item.id}`,
                    from: categoryPoint,
                    to: itemPoint,
                    fromKey: `category:${definition.id}`,
                    toKey: `memory:${item.id}`,
                    category: definition.id,
                    itemId: item.id,
                });
                placeEvidenceVertically(item, itemPoint, dirX, definition.id, evidence, edges);
                cursorY += span + ITEM_GAP;
            });
        } else {
            // Top / bottom branches: wrap into balanced horizontal rows so cards never collide.
            const dirY = uy >= 0 ? 1 : -1;
            const rows: ProjectMemoryItem[][] = [];
            for (let i = 0; i < branchItems.length; i += SCATTER_MAX_ITEMS_PER_ROW) {
                rows.push(branchItems.slice(i, i + SCATTER_MAX_ITEMS_PER_ROW));
            }
            let rowY = categoryPoint.y + dirY * 185;
            rows.forEach((row) => {
                const spans = row.map(itemHorizontalSpan);
                const totalW = spans.reduce((sum, span) => sum + span, 0) + (row.length - 1) * ITEM_GAP;
                let cursorX = categoryPoint.x - totalW / 2;
                const rowHasEvidence = row.some((item) => item.evidence.length > 0);
                row.forEach((item, idx) => {
                    const span = spans[idx];
                    const itemPoint = { x: cursorX + span / 2, y: rowY };
                    memory.set(item.id, itemPoint);
                    edges.push({
                        id: `category:${item.id}`,
                        from: categoryPoint,
                        to: itemPoint,
                        fromKey: `category:${definition.id}`,
                        toKey: `memory:${item.id}`,
                        category: definition.id,
                        itemId: item.id,
                    });
                    placeEvidenceHorizontally(item, itemPoint, dirY, definition.id, evidence, edges);
                    cursorX += span + ITEM_GAP;
                });
                rowY += dirY * (rowHasEvidence ? 242 : 122);
            });
        }
    });

    return { center, category, memory, evidence, edges };
}

export function applyGraphPositionOverrides(
    base: ProjectMemoryGraph,
    overrides: ProjectMemoryGraphPositionOverrides,
): ProjectMemoryGraph {
    const center = overrides.center ?? base.center;
    const category = new Map([...base.category].map(([key, point]) => [key, overrides[`category:${key}`] ?? point]));
    const memory = new Map([...base.memory].map(([key, point]) => [key, overrides[`memory:${key}`] ?? point]));
    const evidence = new Map([...base.evidence].map(([key, point]) => [key, overrides[`evidence:${key}`] ?? point]));
    const points = new Map<string, ProjectMemoryGraphPoint>([['center', center]]);
    category.forEach((point, key) => points.set(`category:${key}`, point));
    memory.forEach((point, key) => points.set(`memory:${key}`, point));
    evidence.forEach((point, key) => points.set(`evidence:${key}`, point));
    const edges = base.edges.map((edge) => ({
        ...edge,
        from: points.get(edge.fromKey) ?? edge.from,
        to: points.get(edge.toKey) ?? edge.to,
    }));
    return { center, category, memory, evidence, edges };
}

export function graphPointByKey(graph: ProjectMemoryGraph, key: string): ProjectMemoryGraphPoint | undefined {
    if (key === 'center') return graph.center;
    if (key.startsWith('category:')) return graph.category.get(key.slice('category:'.length) as ProjectMemoryCategory);
    if (key.startsWith('memory:')) return graph.memory.get(key.slice('memory:'.length));
    if (key.startsWith('evidence:')) return graph.evidence.get(key.slice('evidence:'.length));
    return undefined;
}

export function editorPoint(
    graph: ProjectMemoryGraph,
    editor: ProjectMemoryEditorAnchor,
): ProjectMemoryGraphPoint {
    if (editor.itemId) return graph.memory.get(editor.itemId) ?? graph.category.get(editor.category) ?? { x: 0, y: 0 };
    const categoryPoint = graph.category.get(editor.category) ?? { x: 0, y: 0 };
    return { x: categoryPoint.x, y: categoryPoint.y + 102 };
}

export function graphBounds(
    graph: ProjectMemoryGraph,
    activeEditor?: ProjectMemoryGraphPoint,
): ProjectMemoryGraphViewportWindow {
    const points = [
        graph.center,
        ...graph.category.values(),
        ...graph.memory.values(),
        ...graph.evidence.values(),
        ...(activeEditor ? [activeEditor] : []),
    ];
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    return {
        minX: Math.min(...xs) - 170,
        minY: Math.min(...ys) - 110,
        maxX: Math.max(...xs) + 170,
        maxY: Math.max(...ys) + 110,
    };
}

export function readGraphPositionOverrides(identity: string): ProjectMemoryGraphPositionOverrides {
    if (typeof localStorage === 'undefined') return {};
    try {
        const all = JSON.parse(localStorage.getItem(GRAPH_POSITIONS_STORAGE_KEY) || '{}') as Record<string, unknown>;
        const raw = all[identity];
        if (!raw || typeof raw !== 'object') return {};
        const result: ProjectMemoryGraphPositionOverrides = {};
        Object.entries(raw as Record<string, unknown>).slice(0, 2200).forEach(([key, value]) => {
            if (!value || typeof value !== 'object') return;
            const point = value as Partial<ProjectMemoryGraphPoint>;
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
            result[key] = { x: Number(point.x), y: Number(point.y) };
        });
        return result;
    } catch {
        return {};
    }
}

export function curvePath(from: ProjectMemoryGraphPoint, to: ProjectMemoryGraphPoint): string {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.abs(dy) > Math.abs(dx) * 1.25) {
        const bend = Math.max(40, Math.abs(dy) * 0.44);
        const dir = dy >= 0 ? 1 : -1;
        return `M ${from.x} ${from.y} C ${from.x} ${from.y + bend * dir}, ${to.x} ${to.y - bend * dir}, ${to.x} ${to.y}`;
    }
    const bend = Math.max(45, Math.abs(dx) * 0.44);
    const direction = dx >= 0 ? 1 : -1;
    return `M ${from.x} ${from.y} C ${from.x + bend * direction} ${from.y}, ${to.x - bend * direction} ${to.y}, ${to.x} ${to.y}`;
}

export function computeGraphViewportWindow(
    itemCount: number,
    viewport: { width: number; height: number },
    view: { x: number; y: number; zoom: number },
): ProjectMemoryGraphViewportWindow | null {
    if (itemCount < GRAPH_FULL_RENDER_ITEM_LIMIT) return null;
    const overscan = GRAPH_VIEWPORT_OVERSCAN_PX / view.zoom;
    const halfWidth = viewport.width / 2;
    const halfHeight = viewport.height / 2;
    return {
        minX: (-halfWidth - view.x) / view.zoom - overscan,
        maxX: (halfWidth - view.x) / view.zoom + overscan,
        minY: (-halfHeight - view.y) / view.zoom - overscan,
        maxY: (halfHeight - view.y) / view.zoom + overscan,
    };
}

export function sameGraphViewportWindow(
    current: ProjectMemoryGraphViewportWindow | null,
    next: ProjectMemoryGraphViewportWindow | null,
): boolean {
    if (current === next) return true;
    if (!current || !next) return false;
    return Math.abs(current.minX - next.minX) < 1
        && Math.abs(current.maxX - next.maxX) < 1
        && Math.abs(current.minY - next.minY) < 1
        && Math.abs(current.maxY - next.maxY) < 1;
}

export function isPointInGraphWindow(
    point: ProjectMemoryGraphPoint | undefined,
    window: ProjectMemoryGraphViewportWindow | null,
): boolean {
    return Boolean(point && (
        !window
        || (point.x >= window.minX && point.x <= window.maxX
            && point.y >= window.minY && point.y <= window.maxY)
    ));
}
