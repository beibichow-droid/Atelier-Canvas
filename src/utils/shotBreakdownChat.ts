import { readShotBreakdownResult, shotBreakdownResultToMarkdown } from './shotBreakdown';
import type { CanvasNode, NodeGroup } from '../types';
import { getGroupFrameBounds } from './groupHelpers';

export const SHOT_BREAKDOWN_CHAT_CHIP = 'shot-breakdown';

export function isShotBreakdownChatChip(file: { _chipKind?: string } | null | undefined): boolean {
    return String(file?._chipKind || '') === SHOT_BREAKDOWN_CHAT_CHIP;
}

export function shotBreakdownSourceId(node: CanvasNode | null | undefined): string {
    return String(
        (node?.settings as Record<string, unknown> | undefined)?.shotBreakdownSourceNodeId || '',
    ).trim();
}

export function isShotBreakdownOutputNode(node: CanvasNode | null | undefined): boolean {
    return Boolean(node && node.type !== 'shot-breakdown' && shotBreakdownSourceId(node));
}

export function isShotBreakdownCanvasGroup(group: NodeGroup, nodesById: Map<string, CanvasNode>): boolean {
    const name = String(group.name || '');
    if (/^分镜组\d+|动态｜|音乐｜/.test(name)) return true;
    return group.nodeIds.some((id) => isShotBreakdownOutputNode(nodesById.get(id)));
}

function rectsOverlap(
    a: { x: number; y: number; width: number; height: number },
    rect: { left: number; top: number; right: number; bottom: number },
): boolean {
    return !(
        a.x + a.width < rect.left ||
        a.x > rect.right ||
        a.y + a.height < rect.top ||
        a.y > rect.bottom
    );
}

/** 框选命中拉片组任一成员或组框时，把整组成员和拉片源节点一并选中 */
export function expandShotBreakdownMarqueeSelection(
    selectedIds: ReadonlySet<string>,
    nodes: CanvasNode[],
    groups: NodeGroup[] = [],
    rect?: { left: number; top: number; right: number; bottom: number } | null,
): Set<string> {
    const next = new Set(selectedIds);
    if (!next.size && !rect) return next;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const group of groups) {
        if (!isShotBreakdownCanvasGroup(group, byId)) continue;
        const memberHit = group.nodeIds.some((id) => next.has(id));
        const frameHit = rect ? rectsOverlap(getGroupFrameBounds(group, nodes), rect) : false;
        if (!memberHit && !frameHit) continue;
        for (const id of group.nodeIds) next.add(id);
        for (const id of group.nodeIds) {
            const sourceId = shotBreakdownSourceId(byId.get(id));
            if (sourceId) next.add(sourceId);
        }
    }
    return next;
}

export function shotBreakdownNodeMarkdown(node: CanvasNode | null | undefined): string {
    if (!node || node.type !== 'shot-breakdown') return '';
    const result = readShotBreakdownResult(node.settings as Record<string, unknown> | undefined);
    if (!result) return '';
    return shotBreakdownResultToMarkdown(result).trim();
}

function shotBreakdownGroupInventoryMarkdown(
    sourceId: string,
    selectedIds: string[],
    nodes: CanvasNode[],
    groups: NodeGroup[] = [],
): string {
    const selected = new Set(selectedIds);
    const related = groups.filter((group) =>
        group.nodeIds.some((id) => {
            if (!selected.has(id) && !selected.has(sourceId)) return false;
            const node = nodes.find((n) => n.id === id);
            return shotBreakdownSourceId(node) === sourceId || selected.has(id);
        }),
    );
    if (!related.length) return '';
    const lines = ['## 画布引用（分镜组 / 动态组 / 音乐参考）'];
    for (const group of related) {
        const members = group.nodeIds
            .map((id) => nodes.find((n) => n.id === id))
            .filter((node): node is CanvasNode => Boolean(node));
        const names = members.map((node) => node.nodeName || node.id).join('、');
        const audio = members.some(
            (node) => (node.settings as Record<string, unknown> | undefined)?.mediaType === 'audio',
        );
        lines.push(
            `- ${group.name || '未命名组'}（${members.length}）${audio ? ' · 音频' : ''}：${names}`,
        );
    }
    return lines.join('\n');
}

export function collectShotBreakdownNodesFromSelection(
    nodeIds: string[],
    nodes: CanvasNode[],
): CanvasNode[] {
    if (!nodeIds.length || !nodes.length) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const sources = new Map<string, CanvasNode>();
    for (const id of nodeIds) {
        const node = byId.get(id);
        if (!node) continue;
        if (node.type === 'shot-breakdown') {
            sources.set(node.id, node);
            continue;
        }
        const sourceId = shotBreakdownSourceId(node);
        if (!sourceId) continue;
        const source = byId.get(sourceId);
        if (source?.type === 'shot-breakdown') sources.set(source.id, source);
    }
    return [...sources.values()];
}

export function shotBreakdownChipDedupeKey(sourceNodeId: string): string {
    return `chip:${SHOT_BREAKDOWN_CHAT_CHIP}:${String(sourceNodeId || '').trim()}`;
}

export function buildShotBreakdownComposerChip(
    node: CanvasNode,
    extra?: { selectedIds?: string[]; nodes?: CanvasNode[]; groups?: NodeGroup[] },
): {
    name: string;
    displayName: string;
    type: string;
    isText: true;
    isImage: false;
    isVideo: false;
    content: string;
    _chipKind: typeof SHOT_BREAKDOWN_CHAT_CHIP;
    _canvasNodeId: string;
} | null {
    const body = shotBreakdownNodeMarkdown(node);
    if (!body) return null;
    const inventory =
        extra?.selectedIds && extra.nodes
            ? shotBreakdownGroupInventoryMarkdown(node.id, extra.selectedIds, extra.nodes, extra.groups)
            : '';
    return {
        name: '逐帧拉片.md',
        displayName: '逐帧拉片',
        type: 'text/markdown',
        isText: true,
        isImage: false,
        isVideo: false,
        content: inventory ? `${inventory}\n\n${body}` : body,
        _chipKind: SHOT_BREAKDOWN_CHAT_CHIP,
        _canvasNodeId: node.id,
    };
}

export function composeShotBreakdownIntoChatMessage(
    userText: string,
    files: Array<{ _chipKind?: string; content?: string; displayName?: string; name?: string }>,
): string {
    const notes = files
        .filter((file) => isShotBreakdownChatChip(file))
        .map((file) => String(file.content || '').trim())
        .filter(Boolean);
    if (!notes.length) return userText;
    const block = [
        '【逐帧拉片】框选带入的拉片元数据（分镜组 / 运镜动态 / 音乐参考）。',
        '先读拉片节点和下面的组清单，再结合对话附件的关键帧、运镜片段做视觉分析；音乐节点按音频处理。',
        '复刻时必须引入对应分镜组、动态组和音乐参考，汇总成可直接使用的中文提示词。',
        '',
        notes.join('\n\n'),
    ].join('\n');
    const question = String(userText || '').trim();
    return question ? `${block}\n\n【用户】\n${question}` : block;
}

const SHOT_BREAKDOWN_API_USER_MARKER = '\n【用户】\n';
const SHOT_BREAKDOWN_API_PREFIX_RE = /【逐帧拉片】框选带入的拉片元数据/;

/** 气泡只显示用户原话，API 包装前缀留给模型，不出现在聊天记录里 */
export function displayShotBreakdownUserMessage(content: string): string {
    const text = String(content || '');
    if (!SHOT_BREAKDOWN_API_PREFIX_RE.test(text)) return text;
    const markerAt = text.indexOf(SHOT_BREAKDOWN_API_USER_MARKER);
    if (markerAt >= 0) return text.slice(markerAt + SHOT_BREAKDOWN_API_USER_MARKER.length).trim();
    return text.replace(/\n*【逐帧拉片】框选带入的拉片元数据[\s\S]*$/, '').trim();
}
