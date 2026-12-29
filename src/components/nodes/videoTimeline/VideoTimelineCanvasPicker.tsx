import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasNode } from '../../../types';
import { showAppToast } from '../../../utils/appToastBridge';
import { resolveReferenceStripVideoPlayUrl } from '../../../utils/connectedReferenceStripUtils';
import { getGenImageVideoOutputUrlAndAssetId } from '../../../utils/genNodeOutputUrl';
import { getGenNodeOssVideoPlaybackUrl } from '../../../utils/globalOssMaterial';
import type { VideoTimelineSource } from './types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface VideoTimelineCanvasPickerProps {
    targetNodeId: string;
    nodes: CanvasNode[];
    onCancel: () => void;
    onPick: (source: VideoTimelineSource) => void;
}

const PICKABLE_VIDEO_TYPES = new Set([
    'video-input',
    'gen-video',
    'preview',
    'motion-control',
]);

function makeSourceId(): string {
    const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return `source-${suffix}`;
}

function stringSetting(node: CanvasNode, key: string): string {
    const value = (node.settings as Record<string, unknown> | undefined)?.[key];
    return typeof value === 'string' ? value.trim() : '';
}

function pickNodeVideoUrl(node: CanvasNode): { url: string; assetId?: string } | null {
    if (node.type === 'gen-video') {
        const playUrl = getGenNodeOssVideoPlaybackUrl(node);
        const output = getGenImageVideoOutputUrlAndAssetId(node);
        if (playUrl) return { url: playUrl, assetId: output?.assetId };
        if (output?.url) return output;
    }

    const candidates = [
        node.selectedPreviewVideo,
        node.previewMjVideos?.[0],
        node.content,
        stringSetting(node, 'selectedPreviewVideo'),
        stringSetting(node, 'videoUrl'),
        stringSetting(node, 'generatedVideoUrl'),
        stringSetting(node, 'outputUrl'),
        stringSetting(node, '_ossRemoteUrl'),
        stringSetting(node, '_blobUrl'),
    ];
    const url = candidates.find((candidate) => typeof candidate === 'string' && candidate.trim())?.trim() || '';
    if (!url) return null;
    const assetId =
        node._selectedVideoAssetId ||
        node._contentAssetId ||
        stringSetting(node, '_contentAssetId') ||
        stringSetting(node, '_assetId') ||
        undefined;
    return { url, assetId };
}

export const TIMELINE_ASSET_DND = 'application/x-qdm-timeline-asset';
export const STILL_CLIP_SECONDS = 3;

function pickNodeImageUrl(node: CanvasNode): { url: string; assetId?: string; posterUrl?: string; width?: number; height?: number } | null {
    if (stringSetting(node, 'mediaType') === 'video') return null;
    if (node.type === 'gen-image') {
        const output = getGenImageVideoOutputUrlAndAssetId(node);
        const url = output?.url || node.content || node.thumbnailUrl || '';
        if (!url) return null;
        return { url, assetId: output?.assetId, posterUrl: node.thumbnailUrl || url, width: node.videoMeta?.w, height: node.videoMeta?.h };
    }
    if (node.type === 'input-image' || (node.type === 'preview' && node.previewType !== 'video')) {
        const url = node.content || node.thumbnailUrl || stringSetting(node, 'outputUrl') || '';
        if (!url || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)) return null;
        return {
            url,
            assetId: node._contentAssetId || stringSetting(node, '_assetId') || undefined,
            posterUrl: node.thumbnailUrl || url,
            width: node.videoMeta?.w,
            height: node.videoMeta?.h,
        };
    }
    return null;
}

export function isVideoTimelineCanvasImageSource(node: CanvasNode, targetNodeId: string): boolean {
    if (node.id === targetNodeId || node.type === 'video-timeline') return false;
    return Boolean(pickNodeImageUrl(node));
}

export function isVideoTimelineCanvasPickSource(node: CanvasNode, targetNodeId: string): boolean {
    if (node.id === targetNodeId || node.type === 'video-timeline') return false;
    if (node.type === 'input-image') {
        return stringSetting(node, 'mediaType') === 'video' && Boolean(pickNodeVideoUrl(node));
    }
    if (node.type === 'preview') {
        return (node.previewType === 'video' || Boolean(node.selectedPreviewVideo || node.previewMjVideos?.length)) &&
            Boolean(pickNodeVideoUrl(node));
    }
    return PICKABLE_VIDEO_TYPES.has(node.type) && Boolean(pickNodeVideoUrl(node));
}

function readVideoMetadata(url: string): Promise<{ duration: number; width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        let settled = false;
        const finish = (error?: Error) => {
            if (settled) return;
            settled = true;
            globalThis.clearTimeout(timeout);
            video.onloadedmetadata = null;
            video.onerror = null;
            const result = {
                duration: Number.isFinite(video.duration) ? video.duration : 0,
                width: video.videoWidth || 0,
                height: video.videoHeight || 0,
            };
            video.removeAttribute('src');
            video.load();
            error ? reject(error) : resolve(result);
        };
        const timeout = globalThis.setTimeout(() => finish(new Error('读取视频信息超时')), 10000);
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        video.onloadedmetadata = () => finish();
        video.onerror = () => finish(new Error('无法读取视频'));
        video.src = url;
        video.load();
    });
}

type TimelineCanvasAsset = { nodeId: string; name: string; posterUrl?: string; duration?: number; kind: 'image' | 'video' };

export function listVideoTimelineCanvasAssets(
    nodes: CanvasNode[],
    targetNodeId: string,
): TimelineCanvasAsset[] {
    return nodes.flatMap<TimelineCanvasAsset>((node) => {
        if (isVideoTimelineCanvasPickSource(node, targetNodeId)) {
            return [{
                nodeId: node.id,
                name: node.videoFileName || node.nodeName || '画布视频',
                posterUrl: node.videoPosterUrl || node.thumbnailUrl || undefined,
                duration: node.videoMeta?.duration,
                kind: 'video' as const,
            }];
        }
        if (isVideoTimelineCanvasImageSource(node, targetNodeId)) {
            const image = pickNodeImageUrl(node);
            return [{
                nodeId: node.id,
                name: node.nodeName || '画布图片',
                posterUrl: image?.posterUrl || image?.url,
                duration: STILL_CLIP_SECONDS,
                kind: 'image' as const,
            }];
        }
        return [];
    });
}

export async function buildTimelineSource(node: CanvasNode, root?: HTMLElement | null): Promise<VideoTimelineSource> {
    const image = pickNodeImageUrl(node);
    if (image && !isVideoTimelineCanvasPickSource(node, '')) {
        const size = stringSetting(node, 'imageSize').match(/(\d+)\s*[×xX*]\s*(\d+)/);
        const rendered = root?.querySelector<HTMLImageElement>('img');
        return {
            id: makeSourceId(),
            kind: 'image',
            url: image.url,
            posterUrl: image.posterUrl || image.url,
            fileName: node.nodeName || 'image.png',
            duration: STILL_CLIP_SECONDS,
            width: image.width || Number(size?.[1]) || rendered?.naturalWidth || 1024,
            height: image.height || Number(size?.[2]) || rendered?.naturalHeight || 1024,
            assetId: image.assetId,
            sourceNodeId: node.id,
            localFilePath:
                typeof node._localFilePath === 'string' && node._localFilePath.trim()
                    ? node._localFilePath
                    : stringSetting(node, '_localFilePath') || undefined,
        };
    }

    const picked = pickNodeVideoUrl(node);
    if (!picked) throw new Error('这个节点暂时没有可用的视频');

    const renderedVideo = root?.querySelector('video');
    const renderedPreview = renderedVideo?.currentSrc || renderedVideo?.src || '';
    const previewUrl = renderedPreview || resolveReferenceStripVideoPlayUrl(picked.url, picked.url, node);
    const knownMeta = node.videoMeta;
    const domDuration = renderedVideo && Number.isFinite(renderedVideo.duration) ? renderedVideo.duration : 0;
    let duration = knownMeta?.duration || domDuration || 0;
    let width = knownMeta?.w || renderedVideo?.videoWidth || 0;
    let height = knownMeta?.h || renderedVideo?.videoHeight || 0;
    if (duration <= 0 || width <= 0 || height <= 0) {
        const metadata = await readVideoMetadata(previewUrl || picked.url);
        duration = duration || metadata.duration;
        width = width || metadata.width;
        height = height || metadata.height;
    }
    if (duration <= 0) throw new Error('视频时长无效');

    const posterUrl =
        renderedVideo?.poster ||
        node.videoPosterUrl ||
        node.thumbnailUrl ||
        stringSetting(node, 'videoPosterUrl') ||
        stringSetting(node, 'thumbnailUrl') ||
        undefined;
    const fileNameBase = node.videoFileName || node.nodeName || '画布视频';
    return {
        id: makeSourceId(),
        url: picked.url,
        previewUrl: previewUrl && previewUrl !== picked.url ? previewUrl : undefined,
        posterUrl,
        fileName: /\.[a-z0-9]{2,5}$/i.test(fileNameBase) ? fileNameBase : `${fileNameBase}.mp4`,
        duration,
        width,
        height,
        assetId: picked.assetId,
        sourceNodeId: node.id,
        localFilePath:
            typeof node._localFilePath === 'string' && node._localFilePath.trim()
                ? node._localFilePath
                : stringSetting(node, '_localFilePath') || undefined,
    };
}

export function VideoTimelineCanvasPicker({
    targetNodeId,
    nodes,
    onCancel,
    onPick,
}: VideoTimelineCanvasPickerProps) {
    useUiLanguage();
    const [loading, setLoading] = useState(false);
    const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
    const pickingRef = useRef(false);
    const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
    const eligibleIds = useMemo(
        () => new Set(nodes.filter((node) => isVideoTimelineCanvasPickSource(node, targetNodeId) || isVideoTimelineCanvasImageSource(node, targetNodeId)).map((node) => node.id)),
        [nodes, targetNodeId],
    );

    useEffect(() => {
        const body = document.body;
        const targetRoot = document.querySelector<HTMLElement>(`.node-wrapper[data-node-id="${CSS.escape(targetNodeId)}"]`);
        setPortalTarget(targetRoot?.closest<HTMLElement>('.app-canvas-viewport')
            ?? targetRoot?.closest<HTMLElement>('[data-canvas-container]')
            ?? body);
        body.classList.add('video-timeline-canvas-pick-active');
        const wrappers = Array.from(document.querySelectorAll<HTMLElement>('.node-wrapper[data-node-id]'));
        for (const wrapper of wrappers) {
            const nodeId = wrapper.dataset.nodeId || '';
            if (nodeId === targetNodeId) wrapper.dataset.videoTimelinePickTarget = 'true';
            if (!eligibleIds.has(nodeId)) continue;
            wrapper.dataset.videoTimelinePickEligible = 'true';
            wrapper.dataset.videoTimelinePickName = nodesById.get(nodeId)?.nodeName || 'Video';
        }

        const clearHover = () => {
            document.querySelector<HTMLElement>('[data-video-timeline-pick-hover="true"]')
                ?.removeAttribute('data-video-timeline-pick-hover');
        };
        const onPointerOver = (event: PointerEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            const wrapper = target?.closest<HTMLElement>('[data-video-timeline-pick-eligible="true"]');
            clearHover();
            if (wrapper) wrapper.dataset.videoTimelinePickHover = 'true';
        };
        const onPointerDown = (event: PointerEvent) => {
            if (event.button !== 0 || pickingRef.current) return;
            const target = event.target instanceof Element ? event.target : null;
            const wrapper = target?.closest<HTMLElement>('.node-wrapper[data-node-id]');
            if (!wrapper) return;
            const nodeId = wrapper.dataset.nodeId || '';
            if (!eligibleIds.has(nodeId)) {
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            const startX = event.clientX;
            const startY = event.clientY;
            const pointerId = event.pointerId;
            const onPointerUp = async (upEvent: PointerEvent) => {
                window.removeEventListener('pointerup', onPointerUp, true);
                if (upEvent.pointerId !== pointerId) return;
                upEvent.preventDefault();
                upEvent.stopImmediatePropagation();
                if (Math.hypot(upEvent.clientX - startX, upEvent.clientY - startY) > 4) return;
                const sourceNode = nodesById.get(nodeId);
                if (!sourceNode) return;
                pickingRef.current = true;
                setLoading(true);
                try {
                    const source = await buildTimelineSource(sourceNode, wrapper);
                    onPick(source);
                } catch (error) {
                    showAppToast('error', error instanceof Error ? error.message : '无法添加这个视频', 2600);
                    pickingRef.current = false;
                    setLoading(false);
                }
            };
            window.addEventListener('pointerup', onPointerUp, true);
        };
        const onClick = (event: MouseEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target?.closest('.node-wrapper[data-node-id]')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            onCancel();
        };

        document.addEventListener('pointerover', onPointerOver, true);
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('click', onClick, true);
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            body.classList.remove('video-timeline-canvas-pick-active');
            document.removeEventListener('pointerover', onPointerOver, true);
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('click', onClick, true);
            window.removeEventListener('keydown', onKeyDown, true);
            for (const wrapper of wrappers) {
                wrapper.removeAttribute('data-video-timeline-pick-target');
                wrapper.removeAttribute('data-video-timeline-pick-eligible');
                wrapper.removeAttribute('data-video-timeline-pick-name');
                wrapper.removeAttribute('data-video-timeline-pick-hover');
            }
        };
    }, [eligibleIds, nodesById, onCancel, onPick, targetNodeId]);

    return portalTarget ? createPortal(
        <div className={`video-timeline-canvas-pick-banner ${portalTarget !== document.body ? 'is-canvas-contained' : ''}`} role="status">
            <span>{loading ? tUi("正在添加视频…") : tUi("选择以添加到剪辑时间线")}</span>
            <button type="button" onClick={onCancel} disabled={loading}>{tUi("退出")}</button>
        </div>,
        portalTarget,
    ) : null;
}
