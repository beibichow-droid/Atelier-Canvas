import { useSyncExternalStore } from 'react';

/**
 * 素材宽高比缓存：缩略图加载完成时记下 naturalWidth / naturalHeight，
 * 列表自适应行、瀑布流和画布总览按真实比例排版。未知时按 1:1，加载后再重排一次。
 */
const ratios = new Map<string, number>();
const sizes = new Map<string, { width: number; height: number }>();
const listeners = new Set<() => void>();
let version = 0;
let frame = 0;

function emit() {
    if (frame) return;
    // 一屏缩略图会在同一帧陆续加载完，合并成一次重排。
    frame = requestAnimationFrame(() => { frame = 0; version++; listeners.forEach(listener => listener()); });
}

export function reportMediaSize(id: string, width: number, height: number): void {
    if (!width || !height) return;
    const ratio = width / height;
    const previous = ratios.get(id);
    sizes.set(id, { width, height });
    if (previous && Math.abs(previous - ratio) < 0.01) return;
    ratios.set(id, ratio);
    emit();
}

/** 极端长图会把一行挤没，排版时夹在 0.4–2.6。 */
export function mediaRatio(id: string): number {
    return Math.min(2.6, Math.max(0.4, ratios.get(id) ?? 1));
}

export function mediaSize(id: string): { width: number; height: number } | undefined {
    return sizes.get(id);
}

function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** 订阅版本号：任何比例变化都会让排版组件重算。 */
export function useMediaRatioVersion(): number {
    return useSyncExternalStore(subscribe, () => version, () => version);
}
