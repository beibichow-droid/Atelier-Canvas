import { DENSE_MEDIA_MICRO_THUMB_EDGE } from './denseMediaOverview';
import { stripOssImageProcessParams } from './ossThumbLodUrl';

// 复用远景已经绘制的 128px 位图；跨档接力不增加下载或原图解码。
const snapshots = new Map<string, HTMLCanvasElement>();
const MAX_SNAPSHOTS = 384;

export function canvasThumbSnapshotKey(src: string, width: number, height: number, type: string, dark: boolean): string {
    const ratio = width > 0 && height > 0 ? width / height : 1;
    const edge = DENSE_MEDIA_MICRO_THUMB_EDGE;
    const w = ratio >= 1 ? edge : Math.max(1, Math.round(edge * ratio));
    const h = ratio >= 1 ? Math.max(1, Math.round(edge / ratio)) : edge;
    return `${stripOssImageProcessParams(src) || src}|${w}x${h}|${type}|${dark}`;
}

export function getCanvasThumbSnapshot(key: string): HTMLCanvasElement | undefined {
    return snapshots.get(key);
}

export function cacheCanvasThumbSnapshot(key: string, canvas: HTMLCanvasElement): void {
    snapshots.delete(key);
    snapshots.set(key, canvas);
    if (snapshots.size > MAX_SNAPSHOTS) snapshots.delete(snapshots.keys().next().value!);
}
