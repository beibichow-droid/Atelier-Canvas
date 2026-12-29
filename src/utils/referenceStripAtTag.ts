import type { CanvasNode } from '../types';
import type { ReferenceStripMediaType } from './connectedReferenceStripUtils';
import { inferReferenceStripMediaType } from './connectedReferenceStripUtils';

export type PromptReferenceSlot = { position1Based: number; mediaType: ReferenceStripMediaType };

/** 类型内编号；旧 @N 仍使用参考条的全局槽位。 */
export function referenceStripTypeLabel(
    type: ReferenceStripMediaType,
    position1Based: number,
    refs?: readonly PromptReferenceSlot[],
): string {
    const kind = type === 'image' ? '图片' : type === 'video' ? '视频' : '音频';
    const ordinal = refs
        ? refs.filter(ref => ref.mediaType === type).findIndex(ref => ref.position1Based === position1Based) + 1
        : position1Based;
    return `${kind}${ordinal}`;
}

/** 提示词内存储全局槽位 token：@1 @2 @3；展示时按素材类型分别编号。 */
export function referenceStripSlotTag(position1Based: number): string {
    return `@${position1Based}`;
}

/** 提示词 @ pill 展示文案（底层 token 仍为 @N） */
export function formatPromptReferencePillDisplayLabel(
    mediaType: ReferenceStripMediaType,
    position1Based: number,
    displayLabel?: string,
    refs?: readonly PromptReferenceSlot[],
): string {
    return displayLabel?.trim() || referenceStripTypeLabel(mediaType, position1Based, refs);
}

/** 提示词内 @ 引用 token（含历史 Grok @imgN，展示时同样升为 pill） */
export const PROMPT_REFERENCE_TOKEN_REGEX = /@(?:图片|视频|音频)\d+|@img\d+|@\d+/gi;

export type PromptReferenceDisplayItem = {
    position1Based: number;
    mediaType: ReferenceStripMediaType;
    nodeName: string;
    /** 言绘使用素材名展示，序列化仍使用槽位 token。 */
    displayLabel?: string;
    thumbSrc?: string;
};

/** 节点名称展示：最多 3 字，超出以 ... 结尾 */
export function formatPromptReferenceNodeNameDisplay(name: string, maxChars = 3): string {
    const raw = String(name || '').trim();
    if (!raw) return '参考';
    const chars = Array.from(raw);
    if (chars.length <= maxChars) return raw;
    return `${chars.slice(0, maxChars).join('')}...`;
}

/** 带类型的标签按类型内序号查槽位；@N / 历史 @imgN 保持全局槽位含义。 */
export function parsePromptReferenceTokenPosition(
    rawToken: string,
    refs?: readonly PromptReferenceSlot[],
): number | null {
    const m = String(rawToken || '').match(/^@(图片|视频|音频|img)?(\d+)$/i);
    if (!m) return null;
    const pos = parseInt(m[2], 10);
    if (pos <= 0) return null;
    if (refs && m[1] && m[1].toLowerCase() !== 'img') {
        const type = m[1] === '视频' ? 'video' : m[1] === '音频' ? 'audio' : 'image';
        return refs.filter(ref => ref.mediaType === type)[pos - 1]?.position1Based ?? null;
    }
    return pos;
}

export function countPromptReferenceTokens(text: string): number {
    const re = new RegExp(PROMPT_REFERENCE_TOKEN_REGEX.source, 'g');
    return (text.match(re) || []).length;
}

/** 比较实际引用的槽位，不把不同类型的同号标签当作同一素材。 */
export function promptReferenceTokensEquivalent(a: string, b: string, refs?: readonly PromptReferenceSlot[]): boolean {
    const left = String(a || '').trim();
    const right = String(b || '').trim();
    if (!left || !right) return false;
    if (left === right) return true;
    if (!refs) {
        const typeA = left.match(/^@(图片|视频|音频)/)?.[1];
        const typeB = right.match(/^@(图片|视频|音频)/)?.[1];
        if (typeA && typeB && typeA !== typeB) return false;
    }
    const posA = parsePromptReferenceTokenPosition(left, refs);
    const posB = parsePromptReferenceTokenPosition(right, refs);
    return posA !== null && posA === posB;
}

function cleanupPromptAfterTokenRemoval(text: string): string {
    return text
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/^[ \t]+/, '');
}

const PROMPT_REFERENCE_TOKEN_AT_START_REGEX = /^(?:@(?:图片|视频|音频)\d+|@img\d+|@\d+)/i;

/** 光标紧挨在某个 @ 参考 token 之后时，返回该 token 区间（用于 @ 菜单替换而不是再插一个） */
export function findPromptReferenceTokenEndingAt(
    text: string,
    cursor: number,
): { start: number; end: number; token: string } | null {
    const pos = Math.max(0, Math.min(cursor, text.length));
    const re = new RegExp(PROMPT_REFERENCE_TOKEN_REGEX.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        const end = match.index + match[0].length;
        if (end === pos) {
            return { start: match.index, end, token: match[0] };
        }
        if (match.index >= pos) break;
    }
    return null;
}

/** 从提示词指定偏移处移除该 pill 对应 token；偏移对不上时回退到首个等价 token */
export function removePromptReferenceTokenAtOffset(
    text: string,
    offset: number,
    rawToken: string,
    refs?: readonly PromptReferenceSlot[],
): string {
    if (!text) return text;
    const token = String(rawToken || '').trim();
    if (offset >= 0 && offset <= text.length) {
        const atOffset = text.slice(offset);
        const match = atOffset.match(PROMPT_REFERENCE_TOKEN_AT_START_REGEX);
        if (match && (!token || promptReferenceTokensEquivalent(match[0], token, refs))) {
            return cleanupPromptAfterTokenRemoval(text.slice(0, offset) + atOffset.slice(match[0].length));
        }
        if (token && text.slice(offset, offset + token.length) === token) {
            return cleanupPromptAfterTokenRemoval(text.slice(0, offset) + text.slice(offset + token.length));
        }
    }
    return removePromptReferenceTokenFromText(text, token, refs);
}

/** 从提示词中移除首个匹配的 @ 标签 token（仅删文案，不断开参考条连线） */
export function removePromptReferenceTokenFromText(text: string, rawToken: string, refs?: readonly PromptReferenceSlot[]): string {
    const token = String(rawToken || '').trim();
    if (!token || !text) return text;
    const re = new RegExp(PROMPT_REFERENCE_TOKEN_REGEX.source, 'g');
    let removed = false;
    const next = text.replace(re, (match) => {
        if (removed || !promptReferenceTokensEquivalent(match, token, refs)) return match;
        removed = true;
        return '';
    });
    return cleanupPromptAfterTokenRemoval(next);
}

export type PromptReferenceItem = { type: ReferenceStripMediaType };

/** 模型适配器接收全局槽位；用户写入的类型标签先绑定到对应槽位。 */
export function normalizePromptReferenceTags(prompt: string, refs: readonly PromptReferenceSlot[]): string {
    return prompt.replace(/@(?:图片|视频|音频)\d+/g, token => {
        const position = parsePromptReferenceTokenPosition(token, refs);
        return position ? referenceStripSlotTag(position) : token;
    });
}

/** 生成 API 前：按各类型的实际上传顺序展开引用。 */
export function expandPromptReferenceTags(
    prompt: string,
    refs: PromptReferenceItem[],
): string {
    if (!prompt || refs.length === 0) return prompt;
    const slots = refs.map((ref, index) => ({ mediaType: ref.type, position1Based: index + 1 }));
    return prompt.replace(PROMPT_REFERENCE_TOKEN_REGEX, (token) => {
        const pos = parsePromptReferenceTokenPosition(token, slots);
        if (!pos || !refs[pos - 1]) return token;
        return referenceStripTypeLabel(refs[pos - 1].type, pos, slots);
    });
}

/** Seedance Ark：去掉 UI 插入的 @ 引用，仅保留用户文案 */
export function stripSeedancePromptReferenceTags(prompt: string): string {
    return (prompt || '')
        .replace(/@(图片|视频|音频)\d+/g, '')
        .replace(/@(\d+)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function buildPromptReferenceItems(
    node: CanvasNode,
    orderedUrls: string[],
    getConnectedInputItems?: (
        nodeId: string,
    ) => Array<{ url: string; type: ReferenceStripMediaType }>,
    isSeedanceLikeMaterialsModel?: boolean,
): PromptReferenceItem[] {
    if (node.type === 'gen-video' && isSeedanceLikeMaterialsModel) {
        const mats =
            (node.settings?.seedanceMaterials as Array<{ type: ReferenceStripMediaType }> | undefined) ||
            [];
        return mats.map((m) => ({ type: m.type || 'image' }));
    }
    const items = getConnectedInputItems?.(node.id) ?? [];
    return orderedUrls.map((url, idx) => {
        const declared = items.find((i) => i.url === url)?.type ?? items[idx]?.type;
        return { type: inferReferenceStripMediaType(url, declared) };
    });
}
