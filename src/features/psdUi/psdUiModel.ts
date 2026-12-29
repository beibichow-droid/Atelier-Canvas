import type { PsdUiArtboard, PsdUiNode, PsdUiPlan } from './psdUi';

/** 方案树里的一个节点，附带稳定编号、父级与合并后的包围盒（当前舞台坐标系）。 */
export type PsdUiItem = {
    id: string; node: PsdUiNode; parent: string | null; depth: number;
    box: [number, number, number, number] | null; children: string[];
};
export type PsdUiIndex = { items: Map<string, PsdUiItem>; roots: string[]; order: string[] };
export type PsdUiKind = 'image' | 'text' | 'group' | 'button';

export const kindOf = (node: PsdUiNode): PsdUiKind => (node.button ? 'button' : node.type);

const area = (b: number[]) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
function union(boxes: (number[] | null)[]): PsdUiItem['box'] {
    const valid = boxes.filter((b): b is number[] => !!b && area(b) > 0);
    if (!valid.length) return null;
    return [Math.min(...valid.map(b => b[0])), Math.min(...valid.map(b => b[1])), Math.max(...valid.map(b => b[2])), Math.max(...valid.map(b => b[3]))];
}

/** 把节点树里的 bbox 平移 (-ox, -oy)，用于单画板视图下以画板左上角为 (0,0) 显示。 */
function shiftNodes(nodes: PsdUiNode[], ox: number, oy: number): PsdUiNode[] {
    if (ox === 0 && oy === 0) return nodes;
    return nodes.map(node => ({
        ...node,
        bbox: node.bbox?.length === 4 ? [node.bbox[0] - ox, node.bbox[1] - oy, node.bbox[2] - ox, node.bbox[3] - oy] : node.bbox,
        children: node.children ? shiftNodes(node.children, ox, oy) : undefined,
    }));
}

/** 按选中画板切出对应的舞台坐标系、节点树与偏移量；artboardId 为 null 时展示整张 PSD。 */
export function slicePlanForArtboard(
    plan: PsdUiPlan | null,
    artboardId: number | null,
): { nodes: PsdUiNode[]; canvas: [number, number]; offset: [number, number]; artboard: PsdUiArtboard | null } {
    if (!plan) return { nodes: [], canvas: [750, 1334], offset: [0, 0], artboard: null };
    if (artboardId == null || !plan.artboards?.length) {
        return { nodes: plan.nodes, canvas: plan.canvas, offset: [0, 0], artboard: null };
    }
    const ab = plan.artboards.find(a => a.id === artboardId) || null;
    if (!ab) return { nodes: plan.nodes, canvas: plan.canvas, offset: [0, 0], artboard: null };
    const root = plan.nodes.find(n => n.artboardRoot && n.artboard === ab.id);
    const rawNodes = root?.children || [];
    const [ox, oy] = ab.bbox;
    return {
        nodes: shiftNodes(rawNodes, ox, oy),
        canvas: ab.canvas,
        offset: [ox, oy],
        artboard: ab,
    };
}

/** 给 plan 节点编号（按路径下标，重建方案后保持稳定）并算出组的包围盒。 */
export function indexPlan(nodes: PsdUiNode[]): PsdUiIndex {
    const items = new Map<string, PsdUiItem>(), order: string[] = [];
    const visit = (list: PsdUiNode[], parent: string | null, depth: number): string[] => list.map((node, i) => {
        const id = parent === null ? String(i) : `${parent}.${i}`;
        const item: PsdUiItem = { id, node, parent, depth, box: null, children: [] };
        items.set(id, item); order.push(id);
        item.children = visit(node.children || [], id, depth + 1);
        item.box = node.children?.length ? union(item.children.map(c => items.get(c)!.box)) : union([node.bbox || null]);
        return id;
    });
    return { items, roots: visit(nodes, null, 0), order };
}

/** 根据 PSD 原始图层 ID（src）在方案索引中定位树节点 ID（优先选最外层匹配组或直接对应叶子）。 */
export function findNodeIdBySrc(index: PsdUiIndex, src: number | undefined | null): string | null {
    if (src == null) return null;
    for (const id of index.order) {
        const item = index.items.get(id);
        if (item?.node.src === src) return id;
    }
    for (const id of index.order) {
        const item = index.items.get(id);
        if (item?.node.layers?.includes(src)) return id;
    }
    return null;
}

/** 节点在画面上是否可见（自身或任一祖先隐藏都算隐藏）。 */
export function isShown(index: PsdUiIndex, id: string): boolean {
    for (let cur = index.items.get(id); cur; cur = cur.parent ? index.items.get(cur.parent) : undefined) {
        if (cur.node.visible === false) return false;
    }
    return true;
}

/** 画布点选：在可见的叶子节点里取面积最小的那个，避免总是点到全屏背景。 */
export function hitTest(index: PsdUiIndex, x: number, y: number, showHidden: boolean): string | null {
    let best: { id: string; size: number } | null = null;
    for (const item of index.items.values()) {
        if (item.children.length || !item.box || (!showHidden && !isShown(index, item.id))) continue;
        const [l, t, r, b] = item.box;
        if (x < l || x > r || y < t || y > b) continue;
        const size = area(item.box);
        if (!best || size < best.size) best = { id: item.id, size };
    }
    return best?.id ?? null;
}

/** 选中节点的祖先链（用于在树里自动展开）。 */
export function ancestors(index: PsdUiIndex, id: string): string[] {
    const out: string[] = [];
    for (let p = index.items.get(id)?.parent; p; p = index.items.get(p)?.parent ?? null) out.push(p);
    return out;
}

export function countKinds(index: PsdUiIndex) {
    const counts: Record<PsdUiKind, number> = { image: 0, text: 0, group: 0, button: 0 };
    for (const item of index.items.values()) counts[kindOf(item.node)]++;
    return counts;
}

export function countUnityFeatures(index: PsdUiIndex) {
    let nineSlice = 0;
    let solid = 0;
    let big = 0;
    let aiTouched = 0;
    for (const item of index.items.values()) {
        const n = item.node;
        if (n.type === 'image') {
            if (n.exportMode === 'solid') solid++;
            else if (n.nineSlice) nineSlice++;
            if (n.atlasGroup === 'big') big++;
        }
        if (n.overrideSource === 'ai') aiTouched++;
    }
    return { nineSlice, solid, big, aiTouched };
}

/** 名称、文字内容、角色或文件名包含关键字的节点，以及它们的祖先（树过滤时保留路径）。 */
export function filterIds(index: PsdUiIndex, keyword: string): Set<string> | null {
    const q = keyword.trim().toLowerCase();
    if (!q) return null;
    const keep = new Set<string>();
    for (const item of index.items.values()) {
        const n = item.node;
        const hay = `${n.name} ${n.text?.content || ''} ${n.file || ''} ${n.role || ''} ${n.nineSlice ? '9宫格 nineslice 9s' : ''} ${n.exportMode === 'solid' ? '纯色 solid' : ''}`.toLowerCase();
        if (hay.includes(q)) { keep.add(item.id); ancestors(index, item.id).forEach(a => keep.add(a)); }
    }
    return keep;
}
