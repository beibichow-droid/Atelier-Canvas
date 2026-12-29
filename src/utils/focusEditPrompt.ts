import type { CanvasNode } from '../types';
import type { FocusEditAnalysis, MagicItemPayload } from '../types/focusEdit';
import { buildMagicItemFromAnalysis, serializeMagicItem } from '../types/focusEdit';

export type PromptPart =
    | { type: 'text'; content: string }
    | { type: 'magic_item'; content: string; payload: MagicItemPayload };

const MAGIC_ITEM_PREFIX = '{{magic_item:';

/** 将提示词拆分为文本段与 magic_item 段 */
export function splitPromptByMagicItems(text: string): PromptPart[] {
    const parts: PromptPart[] = [];
    let i = 0;
    while (i < text.length) {
        const start = text.indexOf(MAGIC_ITEM_PREFIX, i);
        if (start === -1) {
            if (i < text.length) parts.push({ type: 'text', content: text.slice(i) });
            break;
        }
        if (start > i) parts.push({ type: 'text', content: text.slice(i, start) });

        const jsonStart = start + MAGIC_ITEM_PREFIX.length;
        let depth = 0;
        let j = jsonStart;
        for (; j < text.length; j++) {
            const ch = text[j];
            if (ch === '{') depth += 1;
            else if (ch === '}') {
                depth -= 1;
                if (depth === 0) {
                    j += 1;
                    break;
                }
            }
        }
        const jsonStr = text.slice(jsonStart, j);
        const end = text.indexOf('}}', j);
        const full = end === -1 ? text.slice(start) : text.slice(start, end + 2);
        try {
            const payload = JSON.parse(jsonStr) as MagicItemPayload;
            parts.push({ type: 'magic_item', content: full, payload });
        } catch {
            parts.push({ type: 'text', content: full });
        }
        i = end === -1 ? text.length : end + 2;
    }
    return parts;
}

export function replaceMagicItemInPrompt(prompt: string, markId: string, item: MagicItemPayload): string {
    const serialized = serializeMagicItem(item);
    const parts = splitPromptByMagicItems(prompt);
    let replaced = false;
    const next = parts
        .map((part) => {
            if (part.type === 'magic_item' && part.payload._markId === markId) {
                replaced = true;
                return serialized;
            }
            return part.type === 'magic_item' ? part.content : part.content;
        })
        .join('');
    if (replaced) return next;
    return prompt.trimEnd() ? `${prompt.trimEnd()} ${serialized}` : `${serialized} `;
}

export function removeMagicItemFromPrompt(prompt: string, markId: string): string {
    const parts = splitPromptByMagicItems(prompt);
    return parts
        .filter((part) => !(part.type === 'magic_item' && part.payload._markId === markId))
        .map((part) => (part.type === 'magic_item' ? part.content : part.content))
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .trimEnd();
}

export function appendMagicItemToPrompt(prompt: string, item: MagicItemPayload): string {
    const serialized = serializeMagicItem(item);
    const trimmed = String(prompt || '').trimEnd();
    return trimmed ? `${trimmed} ${serialized} ` : `${serialized} `;
}

export async function cropFocusEditThumbnail(
    imageUrl: string,
    box2d: [number, number, number, number],
    maxSize = 28,
): Promise<string> {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imageUrl;
    await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('缩略图加载超时')), 12000);
        img.onload = () => {
            window.clearTimeout(timer);
            resolve();
        };
        img.onerror = () => {
            window.clearTimeout(timer);
            reject(new Error('缩略图加载失败'));
        };
    });
    const [x1, y1, x2, y2] = box2d;
    const sx = Math.round(x1 * img.naturalWidth);
    const sy = Math.round(y1 * img.naturalHeight);
    const sw = Math.max(1, Math.round((x2 - x1) * img.naturalWidth));
    const sh = Math.max(1, Math.round((y2 - y1) * img.naturalHeight));
    const scale = Math.min(1, maxSize / Math.max(sw, sh));
    const dw = Math.max(1, Math.round(sw * scale));
    const dh = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return imageUrl;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
    return canvas.toDataURL('image/jpeg', 0.85);
}

export function applyFocusEditMagicItemToGenNode(
    node: CanvasNode,
    item: MagicItemPayload,
    thumbDataUrl: string,
    replaceMarkId?: string,
): Partial<CanvasNode> {
    const prompt = replaceMarkId
        ? replaceMagicItemInPrompt(String(node.prompt || ''), replaceMarkId, item)
        : appendMagicItemToPrompt(String(node.prompt || ''), item);
    const prevCache = (node.settings?.focusEditThumbCache as Record<string, string> | undefined) || {};
    return {
        prompt,
        settings: {
            ...node.settings,
            focusEditThumbCache: {
                ...prevCache,
                [item._markId]: thumbDataUrl,
            },
            focusEditLinkedMarkId: item._markId,
        },
    };
}

export function buildMagicItemForAnalysis(analysis: FocusEditAnalysis): MagicItemPayload {
    return buildMagicItemFromAnalysis(analysis, analysis.activeLevel);
}
