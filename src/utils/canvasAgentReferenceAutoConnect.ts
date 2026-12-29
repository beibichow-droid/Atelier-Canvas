import type { ChatAgentReferenceRole } from './chatAgentReferenceSemantics';

const REFERENCE_NODE_TYPES = new Set(['input-image', 'preview']);
const FIGURE_CN: Record<string, number> = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

export type AutoConnectReferenceLink = {
    nodeId: string;
    role: ChatAgentReferenceRole;
};

export type AutoConnectReferenceNode = {
    id: string;
    type: string;
    nodeName?: string;
    promptPreview?: string;
    hasMedia?: boolean;
};

function parseFigureToken(token: string): number | null {
    if (!token) return null;
    if (/^\d+$/.test(token)) {
        const value = Number(token);
        return Number.isInteger(value) && value > 0 ? value : null;
    }
    return FIGURE_CN[token] || null;
}

function uniqueLinks(links: AutoConnectReferenceLink[]): AutoConnectReferenceLink[] {
    const seen = new Set<string>();
    return links.filter((link) => {
        if (!link.nodeId || seen.has(link.nodeId)) return false;
        seen.add(link.nodeId);
        return true;
    });
}

export function parsePromptReferenceIndexes(text: string): number[] {
    const indexes = new Set<number>();
    const source = String(text || '');
    for (const match of source.matchAll(/@(?:图片)?(\d+)/g)) {
        const index = Number(match[1]);
        if (Number.isInteger(index) && index > 0) indexes.add(index);
    }
    for (const match of source.matchAll(/(?:参考图|附件图|图)\s*([一二三四五六七八九十]|\d+)/g)) {
        const index = parseFigureToken(match[1] || '');
        if (index) indexes.add(index);
    }
    return [...indexes].sort((a, b) => a - b);
}

export function parseProductSequenceNumber(nodeName: string): number | null {
    const match = /(?:成品|海报|卡牌|输出|变体)\s*([一二三四五六七八九十]|\d+)/.exec(String(nodeName || ''));
    return match ? parseFigureToken(match[1] || '') : null;
}

/** 画布上按「参考图N / 附件图N / 图N」命名的参考节点，按编号升序。 */
export function collectNumberedCanvasReferenceLinks(
    nodes: readonly AutoConnectReferenceNode[],
): AutoConnectReferenceLink[] {
    const scored: Array<{ index: number; nodeId: string }> = [];
    for (const node of nodes) {
        if (!REFERENCE_NODE_TYPES.has(node.type)) continue;
        const match = /(?:参考图|附件图|图)\s*([一二三四五六七八九十]|\d+)/.exec(String(node.nodeName || ''));
        if (!match) continue;
        const index = parseFigureToken(match[1] || '');
        if (!index) continue;
        scored.push({ index, nodeId: node.id });
    }
    scored.sort((a, b) => a.index - b.index || a.nodeId.localeCompare(b.nodeId));
    const seen = new Set<number>();
    return scored
        .filter((item) => {
            if (seen.has(item.index)) return false;
            seen.add(item.index);
            return true;
        })
        .map((item) => ({ nodeId: item.nodeId, role: 'primary' as const }));
}

/**
 * Agent 漏掉 connect_nodes 时的补连候选：
 * 1. 已解析的计划参考；
 * 2. 画布上现成的「参考图N」（模型常复用旧节点、不再 create_node input-image）；
 * 3. 调用方提供的本轮/最佳参考兜底。
 */
export function collectConnectableReferenceLinks(params: {
    plannedLinks: readonly AutoConnectReferenceLink[];
    numberedLinks?: readonly AutoConnectReferenceLink[];
    fallbackLinks?: readonly AutoConnectReferenceLink[];
}): AutoConnectReferenceLink[] {
    if (params.plannedLinks.length > 0) return uniqueLinks([...params.plannedLinks]);
    if (params.numberedLinks && params.numberedLinks.length > 0) {
        return uniqueLinks([...params.numberedLinks]);
    }
    return uniqueLinks([...(params.fallbackLinks || [])]);
}

/** 图1 风格 + 其余各出一张：4 附件 → 3 成品。 */
export function isStylePlusPerSubjectLayout(referenceCount: number, productCount = 0): boolean {
    return referenceCount >= 3 && productCount >= 2 && referenceCount === productCount + 1;
}

function resolveProductSequenceNumber(params: {
    targetNodeId: string;
    targetNodeName?: string;
    createdGenNodeIds?: readonly string[];
}): number | null {
    const createdIds = params.createdGenNodeIds || [];
    return parseProductSequenceNumber(params.targetNodeName || '')
        || (createdIds.includes(params.targetNodeId)
            ? createdIds.indexOf(params.targetNodeId) + 1
            : null);
}

function pairStyleWithSubject(
    connectable: readonly AutoConnectReferenceLink[],
    productNumber: number,
): AutoConnectReferenceLink[] {
    const subject = connectable[productNumber];
    return uniqueLinks(subject ? [connectable[0], subject] : [connectable[0]]);
}

/**
 * 多成品时不要把全部参考硬接到每个节点。
 * - 「图1 风格 + 其余各出一张」：成品N 只连 图1 + 图(N+1)，即使此刻只建了第一张海报；
 * - prompt 里写了 @N / 图N：这类批量最多保留风格 + 一个主体，避免长提示词提到图3/图4就全连上；
 * - 单成品或无法判断：连全部候选。
 */
export function pickAutoConnectReferenceLinks(params: {
    targetNodeId: string;
    targetNodeName?: string;
    targetPrompt?: string;
    createdGenNodeIds?: readonly string[];
    connectable: readonly AutoConnectReferenceLink[];
}): AutoConnectReferenceLink[] {
    const connectable = uniqueLinks([...params.connectable]);
    if (connectable.length <= 1) return connectable;

    const productNumber = resolveProductSequenceNumber(params);
    const namedProduct = parseProductSequenceNumber(params.targetNodeName || '');
    const createdCount = params.createdGenNodeIds?.length || 0;
    const styleSubjectBatch =
        isStylePlusPerSubjectLayout(connectable.length, createdCount)
        || (namedProduct != null && connectable.length >= 3 && namedProduct < connectable.length);

    const mentioned = parsePromptReferenceIndexes(params.targetPrompt || '');
    if (mentioned.length > 0) {
        const picked = mentioned
            .map((index) => connectable[index - 1])
            .filter((link): link is AutoConnectReferenceLink => Boolean(link));
        if (styleSubjectBatch) {
            const style = connectable[0];
            const subjects = picked.filter((link) => link.nodeId !== style.nodeId);
            return uniqueLinks([style, ...subjects].slice(0, 2));
        }
        const genCount = params.createdGenNodeIds?.length || 0;
        if (
            genCount > 1 &&
            connectable.length === genCount + 1 &&
            !mentioned.includes(1)
        ) {
            return uniqueLinks([connectable[0], ...picked]);
        }
        return uniqueLinks(picked.length > 0 ? picked : connectable);
    }

    if (styleSubjectBatch && productNumber && productNumber < connectable.length) {
        return pairStyleWithSubject(connectable, productNumber);
    }

    return connectable;
}
