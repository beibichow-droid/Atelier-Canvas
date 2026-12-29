import type { CanvasNode } from '../types';
import { sanitizeCanvasDisplayText } from './canvasDisplayText';
import { getCanvasNodeThumbSyncUrl, getInputImageNodeMediaType } from './canvasNodeThumbUrl';

export const PILE_TEXT_MAX = 320;

export type PileCardKind = 'image' | 'audio' | 'text' | 'other';

export type PileCardModel = {
    kind: PileCardKind;
    thumbUrl: string;
    text: string;
};

export function isPileTextNode(node: { type?: string } | undefined): boolean {
    const type = node?.type;
    return type === 'text-node' || type === 'novel-input' || type === 'script-parse';
}

export function isPileAudioNode(node: CanvasNode | undefined): boolean {
    if (!node) return false;
    if (node.type === 'gen-music' || node.type === 'gen-speech') return true;
    return getInputImageNodeMediaType(node) === 'audio';
}

/** Qiaodoumayi displaySize：文本节点缩到 320 以内，其它类型用自身宽高 */
export function pileDisplaySize(node: { type?: string; width?: number; height?: number }): {
    width: number;
    height: number;
} {
    const width = Math.max(1, node.width ?? 260);
    const height = Math.max(1, node.height ?? 200);
    if (!isPileTextNode(node)) return { width, height };
    const scale = Math.min(PILE_TEXT_MAX / width, PILE_TEXT_MAX / height, 1);
    return { width: width * scale, height: height * scale };
}

function pileCardLabel(node: CanvasNode): string {
    return sanitizeCanvasDisplayText(
        node.nodeName,
        sanitizeCanvasDisplayText(node.prompt, ''),
    );
}

function pileCardText(node: CanvasNode): string {
    return sanitizeCanvasDisplayText(
        node.content,
        sanitizeCanvasDisplayText(node.prompt, pileCardLabel(node)),
    );
}

/** 叠卡 / 折叠飞入：按成员类型画封面，而不是只认图片缩略图 */
export function resolvePileCardModel(node: CanvasNode | undefined): PileCardModel {
    if (!node) return { kind: 'other', thumbUrl: '', text: '' };
    if (isPileAudioNode(node)) {
        return { kind: 'audio', thumbUrl: '', text: pileCardLabel(node) };
    }
    if (isPileTextNode(node)) {
        return { kind: 'text', thumbUrl: '', text: pileCardText(node) };
    }
    const thumbUrl = getCanvasNodeThumbSyncUrl(node);
    if (thumbUrl) return { kind: 'image', thumbUrl, text: '' };
    return { kind: 'other', thumbUrl: '', text: pileCardLabel(node) };
}
