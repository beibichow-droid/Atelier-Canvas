import type { CanvasNode, NodeGroup } from '../types';
import { getCollapsedGroupCardHalfExtents } from './groupHelpers';
import { getNodeTypeName } from './nodeFactory';

export const DEFAULT_WORLD_SIZE = 4000;
export const CONTENT_PADDING = 200;

export function getContentBounds(nodes: CanvasNode[]): { minX: number; minY: number; maxX: number; maxY: number } {
    if (!nodes.length) {
        const h = DEFAULT_WORLD_SIZE / 2;
        return { minX: -h, minY: -h, maxX: h, maxY: h };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
        const x = Number.isFinite(n.x) ? n.x : 0;
        const y = Number.isFinite(n.y) ? n.y : 0;
        const w = Number.isFinite(n.width) && n.width > 0 ? n.width : 200;
        const h = Number.isFinite(n.height) && n.height > 0 ? n.height : 120;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + w);
        maxY = Math.max(maxY, y + h);
    }
    const pad = CONTENT_PADDING;
    return {
        minX: minX - pad,
        minY: minY - pad,
        maxX: maxX + pad,
        maxY: maxY + pad,
    };
}

export function isNodeInCollapsedGroup(nodeId: string, groups: NodeGroup[]): boolean {
    return groups.some((g) => g.collapsed && g.nodeIds.includes(nodeId));
}

export function getCollapsedGroupForNode(nodeId: string, groups: NodeGroup[]): NodeGroup | undefined {
    return groups.find((g) => g.collapsed && g.nodeIds.includes(nodeId));
}

/** 导航/鸟瞰用世界坐标：折叠组内节点映射到叠卡/收纳夹位置 */
export function getNavigatorNodeWorldRect(
    node: CanvasNode,
    groups: NodeGroup[],
    allNodes: CanvasNode[],
): { x: number; y: number; width: number; height: number } {
    const group = getCollapsedGroupForNode(node.id, groups);
    const w = Number.isFinite(node.width) && node.width > 0 ? node.width : 200;
    const h = Number.isFinite(node.height) && node.height > 0 ? node.height : 120;
    if (!group || group.collapsedX == null || group.collapsedY == null) {
        return { x: node.x, y: node.y, width: w, height: h };
    }
    const { halfWidth, halfHeight } = getCollapsedGroupCardHalfExtents(group, allNodes);
    return {
        x: group.collapsedX - halfWidth,
        y: group.collapsedY - halfHeight,
        width: halfWidth * 2,
        height: halfHeight * 2,
    };
}

/** 导航列表与鸟瞰图节点：含折叠组内节点，坐标对齐叠卡/收纳夹 */
export function getNavigatorDisplayNodes(nodes: CanvasNode[], groups: NodeGroup[]): CanvasNode[] {
    return nodes.map((node) => {
        if (!getCollapsedGroupForNode(node.id, groups)) return node;
        const rect = getNavigatorNodeWorldRect(node, groups, nodes);
        return { ...node, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
}

const NAV_STACK_MINIMAP_ID_PREFIX = '__nav_stack__:';

/** 鸟瞰图节点：折叠组只占一个矩形（叠卡位置），不重复绘制成员 */
export function getNavigatorMinimapNodes(nodes: CanvasNode[], groups: NodeGroup[]): CanvasNode[] {
    const collapsedMemberIds = new Set<string>();
    const result: CanvasNode[] = [];

    for (const group of groups) {
        if (!group.collapsed || !group.nodeIds?.length) continue;
        group.nodeIds.forEach((id) => collapsedMemberIds.add(id));
        const firstId = group.nodeIds[0];
        const first = firstId ? nodes.find((n) => n.id === firstId) : undefined;
        if (!first || group.collapsedX == null || group.collapsedY == null) continue;
        const rect = getNavigatorNodeWorldRect(first, groups, nodes);
        result.push({
            ...first,
            id: `${NAV_STACK_MINIMAP_ID_PREFIX}${group.id}`,
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
        });
    }

    for (const node of nodes) {
        if (collapsedMemberIds.has(node.id)) continue;
        result.push(node);
    }
    return result;
}

export function isNavigatorStackMinimapId(id: string): boolean {
    return id.startsWith(NAV_STACK_MINIMAP_ID_PREFIX);
}

export function getNavigatorStackGroupIdFromMinimapId(id: string): string | null {
    if (!isNavigatorStackMinimapId(id)) return null;
    return id.slice(NAV_STACK_MINIMAP_ID_PREFIX.length) || null;
}

export type NavigatorGalleryEntry =
    | { kind: 'node'; node: CanvasNode }
    | {
          kind: 'collapsed-group';
          group: NodeGroup;
          thumbNode: CanvasNode;
          memberNodes: CanvasNode[];
          memberCount: number;
      };

export function getCollapsedGroupDisplayLabel(group: NodeGroup): string {
    return group.name?.trim() || (group.stackMode === 'card' ? '叠卡' : '收纳');
}

export function getCollapsedGroupNavigatorSubtitle(group: NodeGroup, memberCount: number): string {
    const status = group.stackMode === 'card' ? '已折叠' : '已收纳';
    return `${memberCount} 个节点 · ${status}`;
}

/** 「所有节点」画廊：折叠/收纳组合并为一条，成员不再单独列出 */
export function buildNavigatorGalleryEntries(nodes: CanvasNode[], groups: NodeGroup[]): NavigatorGalleryEntry[] {
    const collapsedMemberIds = new Set<string>();
    const entries: NavigatorGalleryEntry[] = [];

    for (const group of groups) {
        if (!group.collapsed || !group.nodeIds?.length) continue;
        const memberNodes = group.nodeIds
            .map((id) => nodes.find((n) => n.id === id))
            .filter((n): n is CanvasNode => Boolean(n));
        if (!memberNodes.length) continue;
        memberNodes.forEach((n) => collapsedMemberIds.add(n.id));
        entries.push({
            kind: 'collapsed-group',
            group,
            thumbNode: memberNodes[0],
            memberNodes,
            memberCount: memberNodes.length,
        });
    }

    for (const node of nodes) {
        if (collapsedMemberIds.has(node.id)) continue;
        entries.push({ kind: 'node', node });
    }
    return entries;
}

export function getNavigatorGalleryEntryId(entry: NavigatorGalleryEntry): string {
    return entry.kind === 'node' ? entry.node.id : `${NAV_STACK_MINIMAP_ID_PREFIX}${entry.group.id}`;
}

/** fzf 风格子序列：查询字符按顺序出现即命中（「图生」能命中「图片生成」） */
export function subsequenceMatch(text: string, query: string): boolean {
    if (!query) return true;
    if (!text) return false;
    const haystack = text.toLowerCase();
    let from = 0;
    for (let i = 0; i < query.length; i++) {
        const at = haystack.indexOf(query[i], from);
        if (at < 0) return false;
        from = at + 1;
    }
    return true;
}

export function matchNavigatorNodeText(node: CanvasNode, q: string): boolean {
    if (!q) return true;
    return (
        subsequenceMatch(getCanvasNodeDisplayLabel(node), q) ||
        subsequenceMatch(getCanvasNodeTypeTag(node), q) ||
        subsequenceMatch(getCanvasNodeTextPreview(node), q)
    );
}

export function matchNavigatorGalleryEntry(
    entry: NavigatorGalleryEntry,
    q: string,
    filter: NavigatorNodeFilterCategory,
): boolean {
    if (filter !== 'all') {
        const nodes = entry.kind === 'node' ? [entry.node] : entry.memberNodes;
        if (!nodes.some((node) => getCanvasNodeFilterCategory(node) === filter)) return false;
    }
    if (!q) return true;

    if (entry.kind === 'node') return matchNavigatorNodeText(entry.node, q);

    return (
        subsequenceMatch(getCollapsedGroupDisplayLabel(entry.group), q) ||
        subsequenceMatch(getCollapsedGroupNavigatorSubtitle(entry.group, entry.memberCount), q) ||
        entry.memberNodes.some((node) => matchNavigatorNodeText(node, q))
    );
}

/** @deprecated 使用 getNavigatorDisplayNodes；保留别名避免遗漏引用 */
export function getVisibleNavigatorNodes(nodes: CanvasNode[], groups: NodeGroup[]): CanvasNode[] {
    return getNavigatorDisplayNodes(nodes, groups);
}

/** 折叠组内节点在导航中的位置说明 */
export function getCanvasNodeNavigatorLocationLabel(node: CanvasNode, groups: NodeGroup[]): string | null {
    const group = getCollapsedGroupForNode(node.id, groups);
    if (!group) return null;
    const name = group.name?.trim() || (group.stackMode === 'card' ? '叠卡' : '收纳');
    return group.stackMode === 'card' ? `${name} · 已折叠` : `${name} · 已收纳`;
}

const TEXT_PREVIEW_MAX = 400;

function stripPreviewHtml(raw: string): string {
    return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function isMediaLikePreview(text: string): boolean {
    return /^(https?:|blob:|data:|asset:|content:|tauri:)/i.test(text)
        || /\.(png|jpe?g|webp|gif|mp4|webm|mov|mp3|wav|ogg)(\?|#|$)/i.test(text);
}

/** 文本/提示词预览：悬停侧栏与无名节点标题共用 */
export function getCanvasNodeTextPreview(node: CanvasNode, max = TEXT_PREVIEW_MAX): string {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const candidates = [
        typeof node.content === 'string' ? node.content : '',
        typeof node.prompt === 'string' ? node.prompt : '',
        typeof settings.prompt === 'string' ? settings.prompt : '',
        typeof settings.text === 'string' ? settings.text : '',
    ];
    for (const raw of candidates) {
        const text = stripPreviewHtml(raw);
        if (!text || isMediaLikePreview(text)) continue;
        return text.length > max ? `${text.slice(0, max)}...` : text;
    }
    return '';
}

/** 与画布节点标题行一致的显示名 */
export function getCanvasNodeDisplayLabel(node: CanvasNode): string {
    if (node.type === 'director-3d') return node.nodeName?.trim() || '3D导演台';
    if (node.type === 'previs-stage') return node.nodeName?.trim() || '预演片场';
    if (node.type === 'three-d-studio') return node.nodeName?.trim() || '3D Studio';
    if (node.type === 'gen-3d') return node.nodeName?.trim() || '3D';
    if (node.type === 'world-3d') return node.nodeName?.trim() || '3D世界';
    const settings = node.settings as Record<string, unknown> | undefined;
    const fromName = node.nodeName?.trim();
    if (fromName) return fromName;
    if (typeof settings?.aiRoleName === 'string' && settings.aiRoleName.trim()) {
        return settings.aiRoleName.trim();
    }
    if (typeof settings?.musicTitle === 'string' && settings.musicTitle.trim()) {
        return settings.musicTitle.trim();
    }
    const preview = getCanvasNodeTextPreview(node, 40);
    if (preview) return preview;
    return '未命名节点';
}

const TYPE_TAG_BY_TYPE: Partial<Record<string, string>> = {
    'gen-video': '视频',
    'video-input': '视频',
    'motion-control': '视频',
    'video-relight': '视频',
    'video-analyze': '视频',
    'shot-breakdown': '视频',
    'video-timeline': '视频',
    'smart-clip': '剪辑',
    'generate-character-video': '视频',
    'generate-scene-video': '视频',
    'camera-movement': '视频',
    'professional-camera': '视频',
    'gen-image': '图片',
    'input-image': '图片',
    'canvas-node': '图片',
    'doodle-canvas': '图片',
    'image-compare': '图片',
    'image-tile': '图片',
    'virtual-try-on': '图片',
    'fal-rembg': '图片',
    'topaz-upscale': '图片',
    'jimeng-super-resolution': '图片',
    'inpaint-crop': '图片',
    'inpaint-stitch': '图片',
    'generate-character-image': '图片',
    'generate-scene-image': '图片',
    'create-character': '图片',
    'create-scene': '图片',
    'gen-music': '音频',
    'gen-speech': '音频',
    'text-node': '文本',
    'novel-input': '文本',
    'script-parse': '文本',
    'character-description': '文本',
    'scene-description': '文本',
    'extract-characters-scenes': '文本',
    'table-editor-node': '文本',
    'storyboard-node': '分镜',
    'storyboard-chart-node': '分镜',
    'custom-agent': '文本',
    'director-3d': '导演台',
    'previs-stage': '预演',
    'gen-3d': '3D',
    'world-3d': '3D世界',
    'three-d-studio': '3D',
    'global-perspective': '3D',
};

/** 侧栏类型标签（短） */
export function getCanvasNodeTypeTag(node: CanvasNode): string {
    if (node.type === 'preview') {
        if (node.previewType === 'video') return '视频';
        if (node.previewType === 'audio') return '音频';
        return '图片';
    }
    return TYPE_TAG_BY_TYPE[node.type] || getNodeTypeName(node.type).replace(/节点$/, '') || '节点';
}

export interface NavigatorNodeSection {
    id: string;
    name: string;
    nodes: CanvasNode[];
    isGroup: boolean;
    /** 折叠/收纳组：侧栏只显示组本身，不展开成员 */
    isCollapsed?: boolean;
    /** 折叠组成员（仅用于搜索匹配） */
    collapsedMemberNodes?: CanvasNode[];
    collapsedMemberCount?: number;
}

export interface NavigatorNodeSectionsResult {
    /** 用户打组的分组（仅含 nodeIds 非空的组） */
    groups: NavigatorNodeSection[];
    /** 未打组的节点，直接平铺展示，不套「未分组」标题 */
    ungroupedNodes: CanvasNode[];
}

export function buildNavigatorNodeSections(
    nodes: CanvasNode[],
    groups: NodeGroup[],
): NavigatorNodeSectionsResult {
    const assigned = new Set<string>();
    const groupSections: NavigatorNodeSection[] = [];

    for (const group of groups) {
        if (group.collapsed) continue;
        if (!group.nodeIds?.length) continue;
        const groupNodes = group.nodeIds
            .map((id) => nodes.find((n) => n.id === id))
            .filter((n): n is CanvasNode => Boolean(n));
        if (!groupNodes.length) continue;
        groupNodes.forEach((n) => assigned.add(n.id));
        groupSections.push({
            id: group.id,
            name: group.name?.trim() || '未命名组',
            nodes: groupNodes,
            isGroup: true,
        });
    }

    for (const group of groups) {
        if (!group.collapsed) continue;
        if (!group.nodeIds?.length) continue;
        const groupNodes = group.nodeIds
            .map((id) => nodes.find((n) => n.id === id))
            .filter((n): n is CanvasNode => Boolean(n));
        if (!groupNodes.length) continue;
        groupNodes.forEach((n) => assigned.add(n.id));
        const baseName = group.name?.trim() || (group.stackMode === 'card' ? '叠卡' : '收纳');
        const suffix = group.stackMode === 'card' ? ' · 已折叠' : ' · 已收纳';
        groupSections.push({
            id: group.id,
            name: baseName + suffix,
            nodes: [],
            isGroup: true,
            isCollapsed: true,
            collapsedMemberNodes: groupNodes,
            collapsedMemberCount: groupNodes.length,
        });
    }

    const displayNodes = getNavigatorDisplayNodes(nodes, groups);
    const ungroupedNodes = displayNodes.filter((n) => !assigned.has(n.id));
    return { groups: groupSections, ungroupedNodes };
}

/** 节点画廊筛选分类（对齐画布节点族 + 源码 图/视/音/文/3D/导演台） */
export type NavigatorNodeFilterCategory =
    | 'all'
    | 'image'
    | 'video'
    | 'audio'
    | 'text'
    | 'world'
    | 'director';

const VIDEO_FILTER_TYPES = new Set<string>([
    'gen-video',
    'video-input',
    'motion-control',
    'video-relight',
    'video-analyze',
    'shot-breakdown',
    'video-timeline',
    'smart-clip',
    'generate-character-video',
    'generate-scene-video',
    'camera-movement',
    'professional-camera',
]);

const AUDIO_FILTER_TYPES = new Set<string>(['gen-music', 'gen-speech']);

const TEXT_FILTER_TYPES = new Set<string>([
    'text-node',
    'novel-input',
    'script-parse',
    'character-description',
    'scene-description',
    'extract-characters-scenes',
    'table-editor-node',
    'storyboard-node',
    'storyboard-chart-node',
    'custom-agent',
]);

const WORLD_FILTER_TYPES = new Set<string>(['gen-3d', 'world-3d', 'three-d-studio', 'global-perspective']);

export function getCanvasNodeFilterCategory(node: CanvasNode): NavigatorNodeFilterCategory {
    if (node.type === 'director-3d' || node.type === 'previs-stage') return 'director';
    if (WORLD_FILTER_TYPES.has(node.type)) return 'world';
    if (node.type === 'preview') {
        if (node.previewType === 'video') return 'video';
        if (node.previewType === 'audio') return 'audio';
        return 'image';
    }
    if (VIDEO_FILTER_TYPES.has(node.type)) return 'video';
    if (AUDIO_FILTER_TYPES.has(node.type)) return 'audio';
    if (TEXT_FILTER_TYPES.has(node.type)) return 'text';
    return 'image';
}

export const NAVIGATOR_FILTER_CHIPS: Array<{
    id: NavigatorNodeFilterCategory;
    label: string;
}> = [
    { id: 'all', label: '全部' },
    { id: 'image', label: '图' },
    { id: 'video', label: '视' },
    { id: 'audio', label: '音' },
    { id: 'text', label: '文' },
    { id: 'world', label: '3D' },
    { id: 'director', label: '导演台' },
];
