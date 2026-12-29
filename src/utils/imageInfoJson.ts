import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../types';
import { getLastUsedModel } from './modelSettingsMemory';
import { createNode } from './nodeFactory';
import { PROMPT_REFERENCE_TOKEN_REGEX, referenceStripSlotTag } from './referenceStripAtTag';

/** qiaodomayi「转成 JSON」隐藏模板：用户不可见，真正发给视觉模型 */
export const IMAGE_INFO_JSON_HIDDEN_PROMPT =
    '将图片内容转换成中文JSON格式，需包含以下内容：' +
    '1. 整体画面描述 ' +
    '2. 周边环境 ' +
    '3. 灯光色温 ' +
    '4. 每个物品的名称、材质说明以及边界框坐标（使用坐标标记位置） ' +
    '5. 吊顶、墙面、地面的材质说明，如果有不同的材质需要分别描述。' +
    '最终输出符合 JSON 格式的中文内容。';

export const IMAGE_INFO_JSON_PROMPT_SUMMARY = '使用图片转 JSON 默认模板生成';
export const IMAGE_INFO_JSON_NODE_NAME = 'Image Info JSON';
/** 与当前画布 HD / 抠图下游节点同一间距 */
export const IMAGE_INFO_JSON_GAP = 88;

export function sourceNodeHasImageContent(node: Pick<CanvasNode, 'content' | 'settings'>): boolean {
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content) return true;
    const settings = (node.settings || {}) as Record<string, unknown>;
    return ['imageUrl', 'originalUrl', 'ossUrl'].some(
        (key) => typeof settings[key] === 'string' && String(settings[key]).trim(),
    );
}

export function resolveImageInfoJsonChatModel(nodes: CanvasNode[]): string | undefined {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const item = nodes[i];
        if (item.type !== 'text-node') continue;
        const model = item.settings?.textNodeChatModel;
        if (typeof model === 'string' && model.trim()) return model.trim();
    }
    return getLastUsedModel('text-node') || undefined;
}

export function computeImageInfoJsonPosition(source: Pick<CanvasNode, 'x' | 'y' | 'width'>) {
    return {
        x: source.x + (source.width || 300) + IMAGE_INFO_JSON_GAP,
        y: source.y,
    };
}

export function buildImageInfoJsonComposerDraft(): string {
    return `${referenceStripSlotTag(1)} ${IMAGE_INFO_JSON_PROMPT_SUMMARY}`;
}

export function isImageInfoJsonDefaultDraft(text: string): boolean {
    const stripped = String(text || '')
        .replace(PROMPT_REFERENCE_TOKEN_REGEX, '')
        .replace(/\s+/g, ' ')
        .trim();
    return !stripped || stripped === IMAGE_INFO_JSON_PROMPT_SUMMARY;
}

export function prettyPrintImageInfoJson(text: string): string {
    const trimmed = String(text || '').trim();
    const match = trimmed.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!match) return trimmed;
    try {
        return JSON.stringify(JSON.parse(match[0]), null, 2);
    } catch {
        return trimmed;
    }
}

export type ImageInfoJsonToken = { kind: 'key' | 'str' | 'num' | 'text'; value: string };

export function tokenizeImageInfoJson(text: string): ImageInfoJsonToken[] {
    const tokens: ImageInfoJsonToken[] = [];
    const re = /("(?:\\.|[^"\\])*")\s*:|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?)/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        if (match.index > last) tokens.push({ kind: 'text', value: text.slice(last, match.index) });
        if (match[1] != null) {
            tokens.push({ kind: 'key', value: match[1] });
            const afterKey = text.slice(match.index + match[1].length, match.index + match[0].length);
            if (afterKey) tokens.push({ kind: 'text', value: afterKey });
        } else if (match[2] != null) {
            tokens.push({ kind: 'str', value: match[2] });
        } else {
            tokens.push({ kind: 'num', value: match[3] });
        }
        last = match.index + match[0].length;
    }
    if (last < text.length) tokens.push({ kind: 'text', value: text.slice(last) });
    return tokens;
}

export function createLinkedImageInfoJsonNode(params: {
    source: CanvasNode;
    nodes: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds?: Dispatch<SetStateAction<Set<string>>>;
}): { ok: true; nodeId: string } | { ok: false; error: string } {
    if (!sourceNodeHasImageContent(params.source)) {
        return { ok: false, error: '图片节点没有可用的图片内容' };
    }
    const id = params.generateId();
    const pos = computeImageInfoJsonPosition(params.source);
    const chatModel = resolveImageInfoJsonChatModel(params.nodes);
    const child = createNode(
        id,
        'text-node',
        pos.x,
        pos.y,
        IMAGE_INFO_JSON_NODE_NAME,
        {
            promptSummary: IMAGE_INFO_JSON_PROMPT_SUMMARY,
            hiddenPromptTemplate: IMAGE_INFO_JSON_HIDDEN_PROMPT,
            imageInfoJson: true,
            textNodeComposerOpen: true,
            textNodeDraftPrompt: buildImageInfoJsonComposerDraft(),
            ...(chatModel ? { textNodeChatModel: chatModel } : {}),
        },
        params.nodes,
    );
    params.setNodes((prev) => [...prev, child]);
    params.setConnections((prev) => [...prev, { id: params.generateId(), from: params.source.id, to: id }]);
    params.setSelectedNodeIds?.(new Set([id]));
    params.setSelectedNodeId?.(id);
    return { ok: true, nodeId: id };
}
