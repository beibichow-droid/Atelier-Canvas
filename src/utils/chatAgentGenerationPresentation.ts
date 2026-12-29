import type { ChatAgentGenerationReceipt, ChatAgentReferenceAsset, ChatAgentToolStep } from '../types';
import type { AtMentionImageAssetItem } from '../components/nodes/genImageVideo/types/genImageVideoNodeTypes';
import { pickAgentReferenceAssetDisplaySrc } from './chatAgentReferenceAssets';

export function collectAgentGenerationReceipts(
    steps: ChatAgentToolStep[] | undefined,
): ChatAgentGenerationReceipt[] {
    const byNode = new Map<string, ChatAgentGenerationReceipt>();
    const upsert = (receipt: ChatAgentGenerationReceipt | undefined) => {
        if (!receipt?.nodeId) return;
        const previous = byNode.get(receipt.nodeId);
        byNode.set(receipt.nodeId, {
            ...(previous || receipt),
            ...receipt,
            nodeId: receipt.nodeId,
            prompt: receipt.prompt || previous?.prompt || '',
            title: receipt.title && receipt.title !== '图片生成' ? receipt.title : previous?.title || '图片生成',
            quantity: Math.max(receipt.quantity || 1, previous?.quantity || 1),
            referenceIndexes:
                receipt.referenceIndexes.length > 0
                    ? receipt.referenceIndexes
                    : previous?.referenceIndexes || [],
            referenceRoles:
                receipt.referenceRoles.length > 0
                    ? receipt.referenceRoles
                    : previous?.referenceRoles || [],
        });
    };

    for (const step of steps || []) {
        const stepReceipts = step.generations?.length
            ? step.generations
            : step.generation
              ? [step.generation]
              : [];
        for (const receipt of stepReceipts) upsert(receipt);

    }
    // 没有提示词或有效名称的通用回执只是占位，不另渲染一张空卡片。
    return [...byNode.values()].filter((receipt) =>
        receipt.prompt.trim() || (receipt.title.trim() && !/^(图片|视频)生成$/.test(receipt.title.trim())),
    );
}


type PromptPart =
    | { kind: 'text'; text: string }
    | {
          kind: 'reference';
          raw: string;
          label: string;
          title: string;
          src: string;
          assetId?: string;
          sourceNodeId?: string;
          fileRefId?: string;
      };

export function fileRefIdForAsset(asset: ChatAgentReferenceAsset): string {
    return asset.assetId || asset.sourceNodeId || `img-${asset.index}`;
}

export type GenerationReferenceChip = {
    index: number;
    role: string;
    roleLabel: string;
    name: string;
    src: string;
    assetId?: string;
    sourceNodeId?: string;
};

export type GenerationReferenceGroup = {
    role: string;
    label: string;
    items: GenerationReferenceChip[];
};

const REFERENCE_ROLE_LABEL: Record<string, string> = {
    style: '视觉风格参考',
    character: '角色主体参考',
    supplementary: '材质参考',
    primary: '参考图',
};

const REFERENCE_ROLE_ORDER = ['style', 'character', 'primary', 'supplementary'];

function resolveReceiptReference(
    index: number,
    assets: ChatAgentReferenceAsset[],
    canvasItems: AtMentionImageAssetItem[] = [],
): Pick<GenerationReferenceChip, 'name' | 'src' | 'assetId' | 'sourceNodeId'> {
    const asset = assets.find((item) => item.index === index);
    const canvasById = new Map(canvasItems.map((item) => [item.sourceCanvasNodeId, item]));
    let canvas = canvasById.get(asset?.sourceNodeId || '');
    if (!canvas && asset) {
        const byAssetId = asset.assetId ? canvasItems.filter((item) => item.canvasAssetId === asset.assetId) : [];
        const urls = [asset.url, asset.preview].filter(Boolean);
        const matches = byAssetId.length
            ? byAssetId
            : canvasItems.filter((item) =>
                  urls.some((url) => url === item.canvasImageUrl || url === item.thumbnailUrl || url === item.canvasSourceUrl),
              );
        if (matches.length === 1) canvas = matches[0];
    }
    return {
        name: asset?.name || canvas?.name || `图${index}`,
        src: asset ? pickAgentReferenceAssetDisplaySrc(asset) : canvas?.thumbnailUrl || canvas?.canvasImageUrl || '',
        assetId: asset?.assetId || canvas?.canvasAssetId,
        sourceNodeId: canvas?.sourceCanvasNodeId || asset?.sourceNodeId,
    };
}

/** 任务完成后展示在提示词上方的参考图缩略图，按风格/角色分组。 */
export function collectGenerationReferenceGroups(
    receipt: Pick<ChatAgentGenerationReceipt, 'referenceIndexes' | 'referenceRoles'>,
    assets: ChatAgentReferenceAsset[],
    canvasItems: AtMentionImageAssetItem[] = [],
): GenerationReferenceGroup[] {
    const chips = receipt.referenceIndexes.map((index, i) => {
        const role = String(receipt.referenceRoles[i] || 'primary');
        return {
            index,
            role,
            roleLabel: REFERENCE_ROLE_LABEL[role] || '参考图',
            ...resolveReceiptReference(index, assets, canvasItems),
        };
    });
    const groups: GenerationReferenceGroup[] = [];
    const seen = new Set<string>();
    for (const role of [...REFERENCE_ROLE_ORDER, ...chips.map((chip) => chip.role)]) {
        if (seen.has(role)) continue;
        seen.add(role);
        const items = chips.filter((chip) => chip.role === role);
        if (items.length === 0) continue;
        groups.push({
            role,
            label: REFERENCE_ROLE_LABEL[role] || '参考图',
            items,
        });
    }
    return groups;
}

/** 完整节点 ID 优先于数字编号；只用精确来源，缺失素材不能被其它图顶替。 */
export function splitGenerationPromptReferences(
    prompt: string,
    receipt: Pick<ChatAgentGenerationReceipt, 'referenceIndexes'>,
    assets: ChatAgentReferenceAsset[],
    canvasItems: AtMentionImageAssetItem[] = [],
): PromptPart[] {
    const byIndex = new Map(assets.map((asset) => [asset.index, asset]));
    const byNode = new Map(assets.filter((asset) => asset.sourceNodeId).map((asset) => [asset.sourceNodeId, asset]));
    const canvasById = new Map(canvasItems.map((item) => [item.sourceCanvasNodeId, item]));
    const parts: PromptPart[] = [];
    // 先匹配 @0-abc 等完整节点 ID，避免截成 @0 并把剩余 ID 泄漏到正文。
    const pattern = /@(?:[a-z0-9_]+(?:-[a-z0-9_]+)+|(?:图片|img)?\d+)(?![a-z0-9_-])/gi;
    let cursor = 0;
    for (const match of prompt.matchAll(pattern)) {
        const offset = match.index!;
        if (offset > cursor) parts.push({ kind: 'text', text: prompt.slice(cursor, offset) });
        const raw = match[0].slice(1);
        const number = raw.match(/^(?:图片|img)?(\d+)$/i);
        const index = number ? (receipt.referenceIndexes[Number(number[1]) - 1] || Number(number[1])) : undefined;
        const nodeId = raw.startsWith('canvas-') ? raw.slice(7) : raw;
        const asset = number ? byIndex.get(index!) : byNode.get(nodeId);
        let canvas = canvasById.get(asset?.sourceNodeId || (number ? '' : nodeId));
        if (!canvas && asset) {
            // 旧附件可能先进入聊天、后由 Agent 放入画布；只按素材身份匹配，名称不参与定位。
            const byAssetId = asset.assetId ? canvasItems.filter((item) => item.canvasAssetId === asset.assetId) : [];
            const urls = [asset.url, asset.preview].filter(Boolean);
            const matches = byAssetId.length ? byAssetId : canvasItems.filter((item) =>
                urls.some((url) => url === item.canvasImageUrl || url === item.thumbnailUrl || url === item.canvasSourceUrl),
            );
            if (matches.length === 1) canvas = matches[0];
        }
        const src = asset ? pickAgentReferenceAssetDisplaySrc(asset) : canvas?.thumbnailUrl || canvas?.canvasImageUrl || '';
        const assetId = asset ? asset.assetId : canvas?.canvasAssetId;
        const available = Boolean(src || assetId);
        parts.push({
            kind: 'reference',
            raw: match[0],
            label: available ? (asset?.name || canvas?.name || (number ? `图${index}` : 'image')) : '参考图缺失',
            title: available ? (asset?.name || canvas?.name || `图${index}`) : `无法找到原素材：${match[0]}`,
            src,
            assetId,
            sourceNodeId: canvas?.sourceCanvasNodeId || asset?.sourceNodeId,
            fileRefId: available
                ? (asset ? fileRefIdForAsset(asset) : assetId || canvas?.sourceCanvasNodeId || (number ? `img-${index}` : ''))
                : undefined,
        });
        cursor = offset + match[0].length;
    }
    if (cursor < prompt.length) parts.push({ kind: 'text', text: prompt.slice(cursor) });
    return parts;
}

export function rewritePromptAtMentionsToFileRefs(
    prompt: string,
    receipt: Pick<ChatAgentGenerationReceipt, 'referenceIndexes'>,
    assets: ChatAgentReferenceAsset[],
    canvasItems: AtMentionImageAssetItem[] = [],
): string {
    if (!prompt || !prompt.includes('@')) return prompt;
    return splitGenerationPromptReferences(prompt, receipt, assets, canvasItems)
        .map((part) => {
            if (part.kind === 'text') return part.text;
            return part.fileRefId ? `{{file_ref:${part.fileRefId}}}` : part.raw;
        })
        .join('');
}

export function rewriteGenerationBodyAtMentions(
    text: string,
    receipts: ChatAgentGenerationReceipt[],
    assets: ChatAgentReferenceAsset[],
    canvasItems: AtMentionImageAssetItem[] = [],
): string {
    if (!text || receipts.length === 0 || !text.includes('@')) return text;
    let next = text;
    for (const receipt of receipts) {
        next = rewritePromptAtMentionsToFileRefs(next, receipt, assets, canvasItems);
    }
    return next;
}

export function referenceAssetsToDisplayAttachments(assets: ChatAgentReferenceAsset[] | undefined): import('./chatAttachmentDisplay').ChatDisplayAttachment[] {
    return (assets || [])
        .map((asset) => {
            const src = pickAgentReferenceAssetDisplaySrc(asset) || asset.preview || asset.url || '';
            if (!src && !asset.assetId) return null;
            return {
                fileId: fileRefIdForAsset(asset),
                src,
                type: 'image' as const,
                fileName: asset.name || `图${asset.index}`,
                sourceNodeId: asset.sourceNodeId,
            };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

function pickLabeledLine(prompt: string, labels: string[]): string {
    for (const line of prompt.split(/\n+/)) {
        const trimmed = line.trim().replace(/^[-*]\s*/, '');
        for (const label of labels) {
            const match = trimmed.match(new RegExp(`^${label}\\s*[：:]\\s*(.+)$`));
            if (match?.[1]) return match[1].trim();
        }
    }
    return '';
}

export function parsePromptHighlights(prompt: string): { headline: string; subtitle: string; composition: string } {
    const text = String(prompt || '').trim();
    const headline = pickLabeledLine(text, ['核心标题', '主标题', '标题']);
    const subtitle = pickLabeledLine(text, ['副标题与代号', '副标题', '代号']);
    const composition = pickLabeledLine(text, ['画面构图', '构图']);
    if (headline || subtitle || composition) {
        return { headline, subtitle, composition };
    }
    return { headline: '', subtitle: '', composition: text };
}

export function hintsToReferenceAssets(
    hints: Array<{ assetId?: string; name?: string; url?: string; displayUrl?: string }> | undefined,
): ChatAgentReferenceAsset[] {
    return (hints || []).map((hint, index) => ({
        index: index + 1,
        name: hint.name || `图${index + 1}`,
        assetId: hint.assetId,
        url: hint.url,
        preview: hint.displayUrl || hint.url,
        role: 'primary' as const,
    }));
}

export function formatQiaodoumayiGenerationBody(
    receipts: ChatAgentGenerationReceipt[],
    nodes: Array<{ id: string; nodeName?: string }>,
    assets: ChatAgentReferenceAsset[] = [],
    canvasItems: AtMentionImageAssetItem[] = [],
): string {
    if (receipts.length === 0) return '';
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const byIndex = new Map(assets.map((asset) => [asset.index, asset]));
    const sections = receipts.map((receipt, index) => {
        const node = byId.get(receipt.nodeId);
        const title = receipt.title && !/^(图片|视频)生成$/.test(receipt.title)
            ? receipt.title
            : node?.nodeName || `海报${index + 1}`;
        const highlights = parsePromptHighlights(receipt.prompt);
        const rewrite = (text: string) => rewritePromptAtMentionsToFileRefs(text, receipt, assets, canvasItems);
        const roleLines = receipt.referenceIndexes.map((imageIndex, refIndex) => {
            const role = receipt.referenceRoles[refIndex] || 'primary';
            const label = REFERENCE_ROLE_LABEL[role] || '参考图';
            const asset = byIndex.get(imageIndex);
            const token = asset ? `{{file_ref:${fileRefIdForAsset(asset)}}}` : `{{file_ref:img-${imageIndex}}}`;
            return `${label}：${token}`;
        });
        const copyLines = [
            highlights.headline ? `核心标题：${rewrite(highlights.headline)}` : '',
            highlights.subtitle ? `副标题与代号：${rewrite(highlights.subtitle)}` : '',
            highlights.composition ? `画面构图：${rewrite(highlights.composition)}` : '',
        ].filter(Boolean);
        return [
            `${index + 1}. ${title}`,
            '',
            `画布节点：{{node_id:${receipt.nodeId}}}`,
            ...roleLines,
            copyLines.length > 0 ? '设计看点与文案：' : '',
            ...copyLines,
        ].filter((line, lineIndex, list) => line !== '' || list[lineIndex - 1] !== '').join('\n');
    });
    return sections.join('\n\n');
}

