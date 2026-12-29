import type { CanvasNode } from '../../../types';
import { puzzleOutputPlacement } from '../../../utils/previewPuzzleLogic';

export function puzzleOutputNodeSize(width?: number, height?: number): { width: number; height: number } {
    const w = Number(width);
    const h = Number(height);
    if (!(w > 0) || !(h > 0)) return { width: 420, height: 320 };
    const ratio = w / h;
    const long = 420;
    if (ratio >= 1) {
        return { width: long, height: Math.max(200, Math.round(long / ratio)) };
    }
    return { width: Math.max(200, Math.round(long * ratio)), height: long };
}

/** 向右新建一张上传节点，不连线、不复用旧节点。 */
export function buildPreviewPuzzleOutputNode(params: {
    preview: CanvasNode;
    generateId: () => string;
    content: string;
    settings?: Record<string, unknown>;
    outputWidth?: number;
    outputHeight?: number;
    assetId?: string;
    nodeName?: string;
}): CanvasNode | null {
    const content = String(params.content || '').trim();
    if (!content) return null;
    const fitted = puzzleOutputNodeSize(params.outputWidth, params.outputHeight);
    const pos = puzzleOutputPlacement(params.preview, fitted.height);
    const assetId = String(params.assetId || '').trim();
    return {
        id: params.generateId(),
        type: 'input-image',
        nodeName: params.nodeName || '拼图 合并图',
        x: pos.x,
        y: pos.y,
        width: fitted.width,
        height: fitted.height,
        content,
        prompt: '',
        settings: {
            mediaType: 'image',
            ...(params.settings || {}),
            ...(assetId ? { _contentAssetId: assetId, _assetId: assetId } : {}),
        },
        ...(assetId ? { _contentAssetId: assetId } : {}),
    };
}
