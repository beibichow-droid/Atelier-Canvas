import type { CanvasNode, Connection } from '../types';

const GEN_NODE_PLACEHOLDER_PROMPT = '视频生成';

export function extractTextFromTextNode(node: CanvasNode): string {
    const textValue = (node.settings?.text as string) || '';
    const promptValue = node.prompt || '';
    const contentValue = typeof node.content === 'string' ? node.content : '';
    const novelValue = (node.settings?.novelContent as string) || '';
    return (textValue || promptValue || contentValue || novelValue).trim();
}

export function extractOutputFromAgentNode(node: CanvasNode): string {
    return ((node.settings?.outputContent as string) || '').trim();
}

export function isGenNodePlaceholderPrompt(prompt: string | undefined | null): boolean {
    return String(prompt || '').trim() === GEN_NODE_PLACEHOLDER_PROMPT;
}

export function isSyncedUpstreamCopy(localPrompt: string, upstreamText: string): boolean {
    const local = localPrompt.trim();
    const upstream = upstreamText.trim();
    return Boolean(local && upstream && local === upstream);
}

/**
 * 提示词框因上游文字/Agent 而隐藏（只显示「提示词由上游节点提供」）时，
 * 复制节点不应把上游正文写进新节点的提示词框。
 */
export function shouldClearHiddenUpstreamPrompt(
    node: CanvasNode,
    connections: Connection[] | undefined,
    allNodes: CanvasNode[] | undefined,
): boolean {
    if (node.type !== 'gen-image' && node.type !== 'gen-video' && node.type !== 'gen-speech') {
        return false;
    }
    if (!connections?.length || !allNodes?.length) return false;
    if (!hasDirectTextOrAgentUpstream(node.id, connections, allNodes)) return false;

    const local = String(node.prompt || '').trim();
    if (!local || isGenNodePlaceholderPrompt(local)) return true;

    const upstream = resolveGenNodeTextFromUpstream({
        nodeId: node.id,
        connections,
        nodes: allNodes,
    }).trim();
    if (!upstream) return false;
    return isSyncedUpstreamCopy(local, upstream);
}

export function isTextOrAgentSourceNode(node: CanvasNode | undefined | null): boolean {
    const type = node?.type;
    return type === 'text-node' || type === 'novel-input' || type === 'custom-agent';
}

/** 误入首尾帧口的文字/Agent 仍视为提示词上游（历史错误路由） */
function isTextOrAgentReadablePort(inputType?: string | null): boolean {
    return !inputType || inputType === 'default' || inputType === 'veo_start' || inputType === 'veo_end';
}

export function uniqueCanvasNodesById(nodes: CanvasNode[]): CanvasNode[] {
    const seen = new Set<string>();
    const out: CanvasNode[] = [];
    for (const node of nodes) {
        const id = String(node?.id || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(node);
    }
    return out;
}

export function collectDirectUpstreamTextAndAgentNodes(
    nodeId: string,
    connections: Connection[] | undefined,
    nodes: CanvasNode[] | undefined,
): { textNodes: CanvasNode[]; agentNodes: CanvasNode[] } {
    if (!nodeId || !connections?.length || !nodes?.length) {
        return { textNodes: [], agentNodes: [] };
    }
    const nodeIdMap = new Map(nodes.map((n) => [n.id, n]));
    const seen = new Set<string>();
    const textNodes: CanvasNode[] = [];
    const agentNodes: CanvasNode[] = [];
    for (const conn of connections) {
        if (conn.to !== nodeId || !isTextOrAgentReadablePort(conn.inputType)) continue;
        const source = nodeIdMap.get(conn.from);
        if (!source || seen.has(source.id) || !isTextOrAgentSourceNode(source)) continue;
        seen.add(source.id);
        if (source.type === 'custom-agent') agentNodes.push(source);
        else textNodes.push(source);
    }
    return { textNodes, agentNodes };
}

export function hasDirectTextOrAgentUpstream(
    nodeId: string,
    connections: Connection[],
    nodes: CanvasNode[],
): boolean {
    const { textNodes, agentNodes } = collectDirectUpstreamTextAndAgentNodes(
        nodeId,
        connections,
        nodes,
    );
    return textNodes.length > 0 || agentNodes.length > 0;
}

/** 按连接顺序直接拼接多段文字（1+1），跳过完全相同的段落 */
export function joinTextPartsWithDedup(parts: string[]): string {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const part of parts) {
        const trimmed = (part || '').trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        result.push(trimmed);
    }
    return result.join('');
}

function resolveEffectiveTextFromSource(
    source: CanvasNode,
    connections: Connection[],
    nodeIdMap: Map<string, CanvasNode>,
    visiting: Set<string>,
): string {
    if (source.type === 'custom-agent') {
        return extractOutputFromAgentNode(source);
    }

    if (source.type !== 'text-node' && source.type !== 'novel-input') {
        return '';
    }

    const local = extractTextFromTextNode(source);
    if (visiting.has(source.id)) {
        return local;
    }
    visiting.add(source.id);

    const upstreamParts: string[] = [];
    const incoming = connections.filter(
        (c) => c.to === source.id && isTextOrAgentReadablePort(c.inputType),
    );
    const seenUp = new Set<string>();
    for (const conn of incoming) {
        if (seenUp.has(conn.from)) continue;
        const upSource = nodeIdMap.get(conn.from);
        if (!upSource || !isTextOrAgentSourceNode(upSource)) continue;
        seenUp.add(conn.from);
        const text = resolveEffectiveTextFromSource(upSource, connections, nodeIdMap, visiting);
        if (text) upstreamParts.push(text);
    }
    visiting.delete(source.id);

    const upstreamMerged = joinTextPartsWithDedup(upstreamParts);
    if (!local) return upstreamMerged;
    if (!upstreamMerged || local === upstreamMerged) return local;
    return joinTextPartsWithDedup([local, upstreamMerged]);
}

/** 生成瞬间：从最新 nodes 聚合上游文字 / Agent / 分镜 JSON（连接顺序 = 拼接顺序，去重） */
export function resolveGenNodeTextFromUpstream(params: {
    nodeId: string;
    connections: Connection[];
    nodes: CanvasNode[];
    storyboardJsonDataRaw?: string | null;
}): string {
    const { nodeId, connections, nodes, storyboardJsonDataRaw } = params;
    if (storyboardJsonDataRaw?.trim()) {
        return storyboardJsonDataRaw.trim();
    }

    const nodeIdMap = new Map(nodes.map((n) => [n.id, n]));
    const textParts: string[] = [];
    const seenSourceIds = new Set<string>();
    const incoming = connections.filter(
        (c) => c.to === nodeId && isTextOrAgentReadablePort(c.inputType),
    );

    for (const conn of incoming) {
        if (seenSourceIds.has(conn.from)) continue;
        const source = nodeIdMap.get(conn.from);
        if (!source || !isTextOrAgentSourceNode(source)) continue;
        seenSourceIds.add(conn.from);
        const text = resolveEffectiveTextFromSource(source, connections, nodeIdMap, new Set());
        if (text) textParts.push(text);
    }

    return joinTextPartsWithDedup(textParts);
}

/** 合并本节点 prompt 与上游；已连接上游时去除重复副本与占位词 */
export function mergeGenNodePromptWithUpstream(
    currentPrompt: string,
    upstreamText: string,
    hasUpstreamConnection: boolean,
): string {
    const current = (currentPrompt || '').trim();
    const upstream = (upstreamText || '').trim();

    if (!hasUpstreamConnection || !upstream) {
        return current || upstream;
    }

    if (!current || current === upstream || isGenNodePlaceholderPrompt(current)) {
        return upstream;
    }

    // 本节点补充指令与上游正文语义不同，保留段落分隔
    return `${current}\n\n${upstream}`;
}

/** 文字节点查看上游正文后的本地显示稿字段；不参与下游聚合、不写回上游 */
export const TEXT_NODE_DISPLAY_TEXT_KEY = 'textNodeDisplayText';

export function readTextNodeLocalDisplayText(settings: Record<string, unknown> | undefined | null): string {
    const raw = settings?.[TEXT_NODE_DISPLAY_TEXT_KEY];
    return typeof raw === 'string' ? raw : '';
}

/**
 * 文字节点正文展示：点开「查看上游文字」后可编辑/复制的是本节点显示稿。
 * 未点开时保持空占位，避免把上游内容误当成可写回的本节点正文。
 */
export function resolveTextNodeDisplayedBodyText(params: {
    isAnalyzing: boolean;
    streamingContent: string;
    aiGenerated?: boolean;
    ownText: string;
    localDisplayText?: string;
    upstreamText: string | null;
    showUpstreamPreview: boolean;
}): string {
    const {
        isAnalyzing,
        streamingContent,
        aiGenerated,
        ownText,
        localDisplayText,
        upstreamText,
        showUpstreamPreview,
    } = params;
    if (isAnalyzing) return streamingContent;
    if (aiGenerated) return ownText;
    if (upstreamText) {
        if (!showUpstreamPreview) return '';
        const local = (localDisplayText || '').trim() ? String(localDisplayText) : '';
        return local || upstreamText;
    }
    return ownText;
}

/** 未查看上游正文时锁定，避免空壳被当成可编辑区；点开预览后解锁 */
export function isTextNodeUpstreamBodyLocked(params: {
    hasUpstreamText: boolean;
    aiGenerated?: boolean;
    showUpstreamPreview: boolean;
}): boolean {
    return Boolean(params.hasUpstreamText) && !params.aiGenerated && !params.showUpstreamPreview;
}

/** 预览态下的改稿只写入本节点显示稿，不写 prompt/content，也不改上游 */
export function shouldPersistTextNodeAsLocalDisplay(params: {
    hasUpstreamText: boolean;
    aiGenerated?: boolean;
    markAiGenerated?: boolean;
}): boolean {
    return Boolean(params.hasUpstreamText) && !params.aiGenerated && !params.markAiGenerated;
}
