import type { CanvasNode } from '../types';
import type { LightboxItem } from '../components/UI/Lightbox';
import { getCanvasNodeOssOriginalUrl } from './globalOssMaterial';
import { getCanvasNodeThumbSyncUrl } from './canvasNodeThumbUrl';
import { isMediaUnavailablePlaceholderUrl } from './urlConverter';

const DEMO_MEDIA_NODE_TYPES = new Set([
    'input-image',
    'gen-image',
    'preview',
    'gen-video',
    'video-input',
]);

function isUsableMediaUrl(url: string | null | undefined): url is string {
    const u = String(url || '').trim();
    if (!u || isMediaUnavailablePlaceholderUrl(u)) return false;
    if (u === 'undefined' || u === 'null') return false;
    return true;
}

function resolveDemoImageUrl(node: CanvasNode): string | null {
    const oss = getCanvasNodeOssOriginalUrl(node, 'image');
    if (isUsableMediaUrl(oss)) return oss.trim();

    const settings = (node.settings || {}) as Record<string, unknown>;
    const remote = String(settings._ossRemoteUrl || '').trim();
    if (isUsableMediaUrl(remote) && !/\/videos?\//i.test(remote)) return remote;

    const content = String(node.content || '').trim();
    if (isUsableMediaUrl(content) && !content.startsWith('data:video')) return content;

    const thumb = getCanvasNodeThumbSyncUrl(node);
    if (isUsableMediaUrl(thumb) && !isCanvasVideoishUrl(thumb)) return thumb.trim();
    return null;
}

function resolveDemoVideoUrl(node: CanvasNode): string | null {
    const oss = getCanvasNodeOssOriginalUrl(node, 'video');
    if (isUsableMediaUrl(oss)) return oss.trim();

    const settings = (node.settings || {}) as Record<string, unknown>;
    const remote = String(settings._ossRemoteUrl || '').trim();
    if (isUsableMediaUrl(remote)) return remote;

    const content = String(node.content || '').trim();
    if (isUsableMediaUrl(content)) return content;

    const thumb = getCanvasNodeThumbSyncUrl(node);
    if (isUsableMediaUrl(thumb) && isCanvasVideoishUrl(thumb)) return thumb.trim();
    return null;
}

function isCanvasVideoishUrl(url: string): boolean {
    const u = url.toLowerCase();
    return (
        u.startsWith('data:video') ||
        /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u) ||
        /\/videos?\//i.test(u)
    );
}

function isVideoNode(node: CanvasNode): boolean {
    if (node.type === 'gen-video' || node.type === 'video-input') return true;
    if (node.previewType === 'video') return true;
    const settings = (node.settings || {}) as Record<string, unknown>;
    return settings.mediaType === 'video';
}

/** 画布从左到右、上到下稳定排序，便于演示顺序可预期。 */
export function sortNodesForDemoPlaylist(nodes: CanvasNode[]): CanvasNode[] {
    return [...nodes].sort((a, b) => {
        const dy = (a.y || 0) - (b.y || 0);
        if (Math.abs(dy) > 24) return dy;
        return (a.x || 0) - (b.x || 0);
    });
}

export type DemoPlaylistEntry = {
    nodeId: string;
    type: 'image' | 'video';
    url: string;
    title?: string;
};

/** 从选中/组内节点收集可演示媒体（优先图片原图 URL）。 */
export function collectDemoPlaylistFromNodes(nodes: CanvasNode[]): DemoPlaylistEntry[] {
    const ordered = sortNodesForDemoPlaylist(
        nodes.filter((n) => DEMO_MEDIA_NODE_TYPES.has(n.type)),
    );
    const out: DemoPlaylistEntry[] = [];
    const seen = new Set<string>();

    for (const node of ordered) {
        if (isVideoNode(node)) {
            const url = resolveDemoVideoUrl(node);
            if (!url || seen.has(url)) continue;
            seen.add(url);
            out.push({
                nodeId: node.id,
                type: 'video',
                url,
                title: node.nodeName || '视频',
            });
            continue;
        }
        const url = resolveDemoImageUrl(node);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        out.push({
            nodeId: node.id,
            type: 'image',
            url,
            title: node.nodeName || '图片',
        });
    }
    return out;
}

/**
 * 构造 Lightbox 演示项。
 * 图片与视频按画布位置混排进同一播放列表，灯箱用 mjImages + mjMediaTypes 翻页。
 */
export function buildDemoLightboxItem(nodes: CanvasNode[]): LightboxItem | null {
    const playlist = collectDemoPlaylistFromNodes(nodes);
    if (playlist.length === 0) return null;

    const urls = playlist.map((p) => p.url);
    const types = playlist.map((p) => p.type);
    const first = playlist[0];
    return {
        id: `demo-playlist-${first.nodeId}`,
        type: first.type,
        url: first.url,
        originalUrl: first.url,
        mjImages: urls,
        mjMediaTypes: types,
        selectedMjImageIndex: 0,
        initialViewMode: 'single',
        title: playlist.length > 1 ? `演示（${playlist.length}）` : first.title,
        preferDisplayUrls: true,
    };
}
