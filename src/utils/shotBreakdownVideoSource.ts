import type { CanvasNode } from '../types';
import { isVideoUrl } from './image';
import { getGenImageVideoOutputUrlAndAssetId } from './genNodeOutputUrl';
import {
    OSS_REMOTE_URL_SETTING_KEY,
    resolveInputImageUrlForDownstream,
} from './globalOssMaterial';

function asUrl(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/** 比 isVideoUrl 宽：OSS /videos/、无后缀公网链、blob 都算视频地址 */
export function looksLikeCanvasVideoUrl(url: unknown): boolean {
    const u = asUrl(url);
    if (!u) return false;
    if (isVideoUrl(u)) return true;
    if (u.startsWith('blob:') || u.startsWith('data:video')) return true;
    if (u.includes('force_video_display=true')) return true;
    const lower = u.toLowerCase();
    return (
        lower.includes('/videos/') ||
        lower.includes('/v1/videos/') ||
        /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(u)
    );
}

function inputImageLooksLikeVideo(node: CanvasNode): boolean {
    const mediaType = String(node.settings?.mediaType || '').toLowerCase();
    if (mediaType === 'video') return true;
    const st = (node.settings || {}) as Record<string, unknown>;
    return (
        looksLikeCanvasVideoUrl(node.content) ||
        looksLikeCanvasVideoUrl(st[OSS_REMOTE_URL_SETTING_KEY]) ||
        looksLikeCanvasVideoUrl(st._ossRemoteUrl)
    );
}

export function isShotBreakdownVideoSourceNode(node: CanvasNode | null | undefined): boolean {
    if (!node) return false;
    if (node.type === 'video-input') return true;
    if (node.type === 'gen-video') return true;
    if (node.type === 'preview') {
        if (node.previewType === 'video') return true;
        if (looksLikeCanvasVideoUrl(node.selectedPreviewVideo) || looksLikeCanvasVideoUrl(node.content)) return true;
        return false;
    }
    if (node.type === 'input-image') return inputImageLooksLikeVideo(node);
    return false;
}

export function resolveShotBreakdownVideoUrl(
    node: CanvasNode | null | undefined,
    connections?: Array<{ from: string; to: string }>,
    nodesById?: Map<string, CanvasNode>,
): string {
    if (!node) return '';
    if (node.type === 'input-image') {
        const downstream = resolveInputImageUrlForDownstream(node);
        if (downstream) return downstream;
        const st = (node.settings || {}) as Record<string, unknown>;
        return asUrl(node.content) || asUrl(st[OSS_REMOTE_URL_SETTING_KEY]) || asUrl(st._ossRemoteUrl);
    }
    if (node.type === 'gen-video') {
        const out = getGenImageVideoOutputUrlAndAssetId(node);
        if (out?.url) return out.url;
        return asUrl(node.content);
    }
    if (node.type === 'preview') {
        return asUrl(node.selectedPreviewVideo) || asUrl(node.content);
    }
    const direct = asUrl(node.content);
    if (direct) return direct;
    if (node.type === 'video-input' && connections && nodesById) {
        for (const conn of connections) {
            if (conn.to !== node.id) continue;
            const upstream = nodesById.get(conn.from);
            if (!upstream || upstream.type === 'video-input') continue;
            if (!isShotBreakdownVideoSourceNode(upstream)) continue;
            const upstreamUrl = resolveShotBreakdownVideoUrl(upstream);
            if (upstreamUrl) return upstreamUrl;
        }
    }
    return '';
}

export function findShotBreakdownVideoSource(
    nodeId: string,
    connections: Array<{ from: string; to: string }>,
    nodesById: Map<string, CanvasNode>,
): CanvasNode | null {
    let firstCandidate: CanvasNode | null = null;
    for (const conn of connections) {
        if (conn.to !== nodeId) continue;
        const source = nodesById.get(conn.from);
        if (!isShotBreakdownVideoSourceNode(source)) continue;
        if (!firstCandidate) firstCandidate = source ?? null;
        if (resolveShotBreakdownVideoUrl(source, connections, nodesById)) {
            return source ?? null;
        }
    }
    return firstCandidate;
}
