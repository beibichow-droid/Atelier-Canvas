import type { CanvasNode, HistoryItem } from '../types';
import { extractNodeNameFromFileName } from '../hooks/useFileDropHandler';

function sanitizePromptLine(raw: string): string {
    return raw
        .split('\n')[0]
        .replace(/^\*+\s*/, '')
        .replace(/\s*\*+$/, '')
        .trim();
}

/** 从历史项提取节点命名基准（不含 -1、-2 后缀） */
export function getHistoryItemNodeNameBase(
    item: HistoryItem,
    canvasNodes?: CanvasNode[]
): string {
    if (item.sourceNodeId && canvasNodes?.length) {
        const src = canvasNodes.find((n) => n.id === item.sourceNodeId);
        let base = src?.nodeName?.trim();
        if (!base || base === '未命名节点') {
            const prompt = src?.prompt && typeof src.prompt === 'string' ? src.prompt : '';
            base = prompt.replace(/\.[^/.]+$/, '').trim();
        }
        if (base) return base;
    }

    const promptRaw = item.prompt?.trim();
    if (promptRaw) {
        if (promptRaw.length < 80 && /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(promptRaw)) {
            return extractNodeNameFromFileName(promptRaw);
        }
        const line = sanitizePromptLine(promptRaw);
        if (line) return line.length > 80 ? line.slice(0, 80) : line;
    }

    if (item.musicTitle?.trim()) return item.musicTitle.trim();

    if (item.localFilePath) {
        return extractNodeNameFromFileName(item.localFilePath.split(/[/\\]/).pop() || '');
    }

    const urlPath = (item.url || item.originalUrl || '').split(/[?#]/)[0] || '';
    const lastSeg = urlPath.split(/[/\\]/).pop();
    if (lastSeg && lastSeg.includes('.')) {
        return extractNodeNameFromFileName(lastSeg);
    }

    if (item.type === 'video') return '视频';
    if (item.type === 'audio') return '音频';
    if (item.type === '3d') return '3D';
    return '图片';
}

/** 画布上已有同名节点时追加 -1、-2 后缀 */
export function buildUniqueNodeNameWithSuffix(base: string, existingNodes: CanvasNode[]): string {
    const trimmed = String(base || '').trim() || '图片';
    const names = new Set(
        existingNodes.map((n) => String(n.nodeName || '').trim()).filter(Boolean)
    );
    if (!names.has(trimmed)) return trimmed;

    let i = 1;
    while (names.has(`${trimmed}-${i}`)) i += 1;
    return `${trimmed}-${i}`;
}

export function resolveUniqueHistoryItemNodeName(
    item: HistoryItem,
    existingNodes: CanvasNode[],
    canvasNodes?: CanvasNode[]
): string {
    const base = getHistoryItemNodeNameBase(item, canvasNodes ?? existingNodes);
    return buildUniqueNodeNameWithSuffix(base, existingNodes);
}
