import type { CanvasNode, Connection } from '../../types';
import { isValidCanvasReferencePickSource, isValidStoryboardCanvasPickSource, getStoryboardCanvasPickImageUrl, getStoryboardCanvasPickImageDisplayUrl } from '../../utils/compactRefCanvasPick';
import { appendShotPairedImageArrays, getStoryboardShotMaxRefImages } from '../../utils/storyboardShotMedia';
import type { CanvasPick, ReferencePickMode, StoryboardPick } from './canvasPickSession';
import { hasSamePortConnection, normalizeConnectionInputType } from '../../utils/connectionDuplicate';

function readShots(node: CanvasNode | undefined): Record<string, unknown>[] | null {
    const value = node?.settings?.shots;
    return Array.isArray(value) && value.every(item => item && typeof item === 'object' && !Array.isArray(item))
        ? value as Record<string, unknown>[] : null;
}
export function hasCanvasPickTarget(nodes: readonly CanvasNode[], pick: CanvasPick): boolean {
    if (pick.kind === 'reference') return nodes.some(node => node.id === pick.targetId);
    const board = nodes.find(node => node.id === pick.target.boardNodeId);
    return readShots(board)?.some(shot => shot.id === pick.target.shotId) ?? false;
}
export function canConnectPickedReference(nodes: readonly CanvasNode[], connections: Connection[], sourceId: string, targetId: string, mode: ReferencePickMode): boolean {
    const source = nodes.find(node => node.id === sourceId), target = nodes.find(node => node.id === targetId);
    return !!source && !!target && isValidCanvasReferencePickSource(source, target, { connections, inputType: mode });
}
export function connectPickedReference(connections: Connection[], nodes: readonly CanvasNode[], sourceId: string, targetId: string, mode: ReferencePickMode, id: string): Connection[] {
    if (!canConnectPickedReference(nodes, connections, sourceId, targetId, mode)) return connections;
    if (mode !== 'default') {
        if (connections.some(c => c.from === sourceId && c.to === targetId && c.inputType === mode)) return connections;
        return [...connections.filter(c => !(c.to === targetId && c.inputType === mode)), { id, from: sourceId, to: targetId, inputType: mode }];
    }
    if (connections.some(c => c.from === sourceId && c.to === targetId && (!c.inputType || c.inputType === 'default'))) return connections;
    return [...connections, { id, from: sourceId, to: targetId }];
}

/** 普通参考在点选期间即时增删；专用参考端口仍沿用原来的替换规则。 */
export function togglePickedReference(connections: Connection[], nodes: readonly CanvasNode[], sourceId: string, targetId: string, mode: ReferencePickMode, id: string): Connection[] {
    if (mode === 'default' && hasSamePortConnection(connections, sourceId, targetId, mode)) {
        if (!nodes.some(node => node.id === targetId)) return connections;
        return connections.filter(c => !(c.from === sourceId && c.to === targetId && normalizeConnectionInputType(c.inputType) === mode));
    }
    return connectPickedReference(connections, nodes, sourceId, targetId, mode, id);
}

/** 在函数式文档更新中读取最新镜头，保留并发编辑与原图/缩略图配对。 */
export function applyStoryboardCanvasPick(nodes: CanvasNode[], pick: StoryboardPick, sourceId: string): CanvasNode[] {
    const source = nodes.find(node => node.id === sourceId);
    if (!source || !isValidStoryboardCanvasPickSource(source)) return nodes;
    const url = getStoryboardCanvasPickImageUrl(source);
    if (!url) return nodes;
    const board = nodes.find(node => node.id === pick.boardNodeId);
    const shots = readShots(board);
    if (!shots) return nodes;
    const shot = shots.find(item => item.id === pick.shotId);
    if (!shot) return nodes;
    let updates: Record<string, unknown>;
    if (pick.pickKind === 'startFrame') updates = { startFrame: url };
    else if (pick.pickKind === 'endFrame') updates = { endFrame: url };
    else {
        const urls: string[] = Array.isArray(shot.image_urls) ? shot.image_urls : typeof shot.image_url === 'string' ? [shot.image_url] : [];
        if (urls.includes(url)) return nodes;
        const thumbs: string[] = Array.isArray(shot.image_thumb_urls) ? shot.image_thumb_urls : [];
        // 历史镜头可能只有 image_url；先补齐已有槽位，避免新缩略图错配到第一张旧图。
        const pairedThumbs = urls.map((existingUrl, index) => thumbs[index] || existingUrl);
        updates = appendShotPairedImageArrays(urls, pairedThumbs, url, getStoryboardCanvasPickImageDisplayUrl(source) || url, getStoryboardShotMaxRefImages(typeof shot.model === 'string' ? shot.model : undefined));
    }
    return nodes.map(node => node !== board ? node : {
        ...node, settings: { ...node.settings, shots: shots.map(item => item !== shot ? item : { ...item, ...updates }) },
    });
}
