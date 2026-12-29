import type { CanvasNode } from '../../types';
import {
    collectInputImageOssOriginalCandidates,
    getGenNodeOssOriginalUrl,
    getInputImageDisplayUrl,
    getInputImageOssRemoteUrl,
} from '../../utils/globalOssMaterial';
import type { SmartEditSource } from './types';

const IMAGE_NODE_TYPES = new Set([
    'input-image',
    'gen-image',
    'preview',
    'topaz-upscale',
    'jimeng-super-resolution',
    'fal-rembg',
    'virtual-try-on',
    'layer-decomposition',
]);

const VIDEO_NODE_TYPES = new Set(['gen-video', 'video-input', 'video-analyze', 'video-timeline', 'motion-control', 'video-relight']);

export type ResolveSmartEditSourceResult =
    | { ok: true; source: SmartEditSource }
    | { ok: false; message: string };

function firstUrl(...candidates: Array<string | null | undefined>): string {
    for (const candidate of candidates) {
        const url = String(candidate || '').trim();
        if (url && url !== 'undefined' && url !== 'null') return url;
    }
    return '';
}

export function isSmartEditSourceNode(node: CanvasNode | undefined | null): boolean {
    if (!node) return false;
    if (VIDEO_NODE_TYPES.has(node.type)) return false;
    if (node.previewType === 'video') return false;
    return IMAGE_NODE_TYPES.has(node.type) || node.previewType === 'image';
}

export function resolveSmartEditImageUrl(node: CanvasNode): string {
    if (node.type === 'input-image') {
        return firstUrl(
            collectInputImageOssOriginalCandidates(node)[0],
            getInputImageOssRemoteUrl(node),
            typeof node.content === 'string' ? node.content : '',
            getInputImageDisplayUrl(node),
        );
    }
    if (node.type === 'gen-image') {
        return firstUrl(
            getGenNodeOssOriginalUrl(node),
            typeof node.content === 'string' ? node.content : '',
        );
    }
    return firstUrl(
        typeof node.content === 'string' ? node.content : '',
        typeof node.thumbnailUrl === 'string' ? node.thumbnailUrl : '',
    );
}

export function resolveSmartEditSource(params: {
    nodes: CanvasNode[];
    selectedIds: Iterable<string>;
}): ResolveSmartEditSourceResult {
    const selected = [...params.selectedIds].filter(Boolean);
    if (selected.length === 0) {
        return { ok: false, message: '请先选中一张图片' };
    }
    if (selected.length > 1) {
        return { ok: false, message: '智能改图一次只能编辑一张图' };
    }
    const node = params.nodes.find((item) => item.id === selected[0]);
    if (!node) {
        return { ok: false, message: '未找到选中的节点' };
    }
    if (!isSmartEditSourceNode(node)) {
        return { ok: false, message: '请选中一张图片后再打开智能改图' };
    }
    const imageUrl = resolveSmartEditImageUrl(node);
    if (!imageUrl) {
        return { ok: false, message: '这张图还没有可编辑的画面' };
    }
    return {
        ok: true,
        source: {
            nodeId: node.id,
            imageUrl,
            title: String(node.nodeName || '图片'),
            width: Math.max(1, Number(node.width) || 1),
            height: Math.max(1, Number(node.height) || 1),
        },
    };
}
