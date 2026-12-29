import {
    isCanvasViewInteracting,
    subscribeCanvasPanActivity,
    subscribeCanvasViewInteracting,
    subscribeCanvasZoomActivity,
} from './canvasDragState';

/** 指针停下再开解码，滑过一排视频节点时不逐个起播。 */
export const CANVAS_HOVER_PLAYBACK_DWELL_MS = 160;

type Listener = (hoverOwnerId: string | null, suppressed: boolean, selectedOwnerId: string | null) => void;

let hoverOwnerId: string | null = null;
/** 全画布至多 1 个「选中解码」槽；与悬停互斥，避免多选挂一堆 preload=metadata。 */
let selectedOwnerId: string | null = null;
let suppressed = false;
let interactionSubscribed = false;
const listeners = new Set<Listener>();

function emit(): void {
    for (const listener of listeners) {
        try {
            listener(hoverOwnerId, suppressed, selectedOwnerId);
        } catch (error) {
            console.error('[canvasHoverPlayback] listener error:', error);
        }
    }
}

function syncHoverSuppressed(): void {
    const next = isCanvasViewInteracting();
    if (next === suppressed && !(next && hoverOwnerId)) return;
    suppressed = next;
    if (next) hoverOwnerId = null;
    // 选中槽在平移时保留归属（播放器可暂停不卸），仅清悬停
    emit();
}

function ensureInteractionSubscription(): void {
    if (interactionSubscribed) return;
    interactionSubscribed = true;
    suppressed = isCanvasViewInteracting();
    subscribeCanvasViewInteracting(syncHoverSuppressed);
    subscribeCanvasPanActivity(syncHoverSuppressed);
    subscribeCanvasZoomActivity(syncHoverSuppressed);
}

export function subscribeCanvasHoverPlayback(listener: Listener): () => void {
    ensureInteractionSubscription();
    listeners.add(listener);
    listener(hoverOwnerId, suppressed, selectedOwnerId);
    return () => listeners.delete(listener);
}

export function isCanvasHoverPlaybackSuppressed(): boolean {
    ensureInteractionSubscription();
    return suppressed;
}

/** ponytail: 悬停或选中任一占用即视为解码忙。多路同时播放再改成按视口限额。 */
export function isCanvasHoverDecoderBusy(): boolean {
    ensureInteractionSubscription();
    return suppressed || hoverOwnerId !== null || selectedOwnerId !== null;
}

export function claimCanvasHoverPlayback(id: string): boolean {
    ensureInteractionSubscription();
    if (!id || suppressed) return false;
    // 选中槽占用时悬停让路，避免再挂第二个 metadata 解码
    if (selectedOwnerId && selectedOwnerId !== id) return false;
    if (hoverOwnerId === id) return true;
    hoverOwnerId = id;
    emit();
    return true;
}

export function releaseCanvasHoverPlayback(id: string): void {
    if (hoverOwnerId !== id) return;
    hoverOwnerId = null;
    emit();
}

export function isCanvasHoverPlaybackOwner(id: string): boolean {
    return hoverOwnerId === id && !suppressed;
}

/**
 * 选中播放全局预算：同时最多 1 个节点可挂选中态 <video preload=metadata>。
 * 后选中者抢槽；抢槽时清掉悬停槽（互斥）。
 */
export function claimCanvasSelectedPlayback(id: string): boolean {
    ensureInteractionSubscription();
    if (!id) return false;
    if (selectedOwnerId === id) return true;
    selectedOwnerId = id;
    if (hoverOwnerId && hoverOwnerId !== id) hoverOwnerId = null;
    emit();
    return true;
}

export function releaseCanvasSelectedPlayback(id: string): void {
    if (selectedOwnerId !== id) return;
    selectedOwnerId = null;
    emit();
}

export function isCanvasSelectedPlaybackOwner(id: string): boolean {
    return selectedOwnerId === id;
}

export function getCanvasSelectedPlaybackOwnerId(): string | null {
    return selectedOwnerId;
}

/** 平移/缩放结束且没有悬停/选中解码器时回调一次窗口；调用方自己去重。 */
export function subscribeCanvasMediaProbeWindow(listener: () => void): () => void {
    ensureInteractionSubscription();
    const fire = () => {
        if (!isCanvasHoverDecoderBusy() && !isCanvasViewInteracting()) listener();
    };
    const unsubHover = subscribeCanvasHoverPlayback(() => fire());
    const unsubPan = subscribeCanvasViewInteracting(() => fire());
    return () => {
        unsubHover();
        unsubPan();
    };
}
