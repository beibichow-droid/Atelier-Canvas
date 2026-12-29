import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { localXFromClientX } from './timelinePointer';
import {
    DRAG_CLICK_THRESHOLD_PX,
    applyClipTrim,
    clipDuration,
    clipTimelineStart,
    collectSnapTargets,
    insertIndexFromTime,
    reorderClips,
    resolveSnapTime,
    type SnapResolution,
} from './timelineMath';
import { AUTO_SCROLL_ACTIVATE_DELAY_MS, horizontalAutoScrollSpeed } from './timelineViewport';
import type { VideoTimelineClip } from './types';

export type TimelineDragKind = 'seek' | 'start' | 'end' | 'reorder';

interface UseTimelineDragOptions {
    worldRef: RefObject<HTMLElement | null>;
    viewportRef: RefObject<HTMLElement | null>;
    clips: VideoTimelineClip[];
    sourceDurations: Map<string, number>;
    pixelsPerSecond: number;
    playheadTime: number;
    precise: boolean;
    onSeek: (time: number, openPreview?: boolean) => void;
    onScrubStart?: () => void;
    onScrub?: (time: number) => void;
    onSelectClip: (clipId: string) => void;
    onHoverTime: (time: number | null) => void;
    onTrimCommit: (clipId: string, edge: 'start' | 'end', sourceTime: number) => void;
    onReorderCommit: (clipId: string, toIndex: number) => void;
}

interface DragSession {
    kind: TimelineDragKind;
    pointerId: number;
    startX: number;
    startY: number;
    clipId?: string;
    clipIndex?: number;
    moved: boolean;
}

export function useTimelineDrag({
    worldRef,
    viewportRef,
    clips,
    sourceDurations,
    pixelsPerSecond,
    playheadTime,
    precise,
    onSeek,
    onScrubStart,
    onScrub,
    onSelectClip,
    onHoverTime,
    onTrimCommit,
    onReorderCommit,
}: UseTimelineDragOptions) {
    const [draftClips, setDraftClips] = useState<VideoTimelineClip[] | null>(null);
    const [insertIndex, setInsertIndex] = useState<number | null>(null);
    const [snappedTime, setSnappedTime] = useState<number | null>(null);
    const [snapKind, setSnapKind] = useState<SnapResolution['kind']>(null);
    const [dragging, setDragging] = useState<TimelineDragKind | null>(null);

    const sessionRef = useRef<DragSession | null>(null);
    const captureRef = useRef<HTMLElement | null>(null);
    const rafRef = useRef(0);
    const autoScrollRafRef = useRef(0);
    const draftRef = useRef<VideoTimelineClip[] | null>(null);
    const insertRef = useRef<number | null>(null);
    const snapRef = useRef<SnapResolution | null>(null);
    const lastClientXRef = useRef(0);
    const lastShiftRef = useRef(false);
    const autoScrollClockRef = useRef({ lastTs: 0, edgeSince: 0 });
    const clipsRef = useRef(clips);
    const preciseRef = useRef(precise);
    const ppsRef = useRef(pixelsPerSecond);
    const playheadRef = useRef(playheadTime);
    const cancelledRef = useRef(false);

    clipsRef.current = clips;
    preciseRef.current = precise;
    ppsRef.current = pixelsPerSecond;
    playheadRef.current = playheadTime;

    const flush = useCallback(() => {
        rafRef.current = 0;
        setDraftClips(draftRef.current);
        setInsertIndex(insertRef.current);
        setSnappedTime(snapRef.current?.snapped ? snapRef.current.time : null);
        setSnapKind(snapRef.current?.snapped ? snapRef.current.kind : null);
    }, []);

    const schedule = useCallback(() => {
        if (rafRef.current !== 0) return;
        rafRef.current = window.requestAnimationFrame(flush);
    }, [flush]);

    const timeFromClientX = useCallback((clientX: number) => {
        const world = worldRef.current;
        if (!world) return 0;
        const total = clipsRef.current.reduce((sum, clip) => sum + clipDuration(clip), 0);
        const x = localXFromClientX(world, clientX);
        return Math.max(0, Math.min(total, x / ppsRef.current));
    }, [worldRef]);

    const applyPointer = useCallback((clientX: number, shiftKey = lastShiftRef.current) => {
        const session = sessionRef.current;
        if (!session || cancelledRef.current) return;
        lastShiftRef.current = shiftKey;

        const clipsNow = clipsRef.current;
        const rawTime = timeFromClientX(clientX);
        const snapped = resolveSnapTime({
            time: rawTime,
            targets: collectSnapTargets(clipsNow, {
                excludeClipId: session.kind === 'seek' ? undefined : session.clipId,
                playheadTime: session.kind === 'seek' ? undefined : playheadRef.current,
            }),
            pixelsPerSecond: ppsRef.current,
            previous: snapRef.current,
            precise: preciseRef.current || shiftKey,
        });
        const pointerTime = snapped.time;
        snapRef.current = snapped;

        if (session.kind === 'seek') {
            (onScrub ?? onSeek)(pointerTime);
            schedule();
            return;
        }

        if ((session.kind === 'start' || session.kind === 'end') && session.clipId && session.clipIndex != null) {
            const clip = clipsNow[session.clipIndex];
            if (!clip) return;
            const sourceTime = clip.sourceStart + (pointerTime - clipTimelineStart(clipsNow, session.clipIndex));
            const nextClip = applyClipTrim(
                clip,
                session.kind,
                sourceTime,
                sourceDurations.get(clip.sourceId) ?? clip.sourceEnd,
            );
            if (!nextClip) return;
            const next = clipsNow.slice();
            next[session.clipIndex] = nextClip;
            draftRef.current = next;
            (onScrub ?? onSeek)(pointerTime);
            schedule();
            return;
        }

        if (session.kind === 'reorder' && session.clipId) {
            insertRef.current = insertIndexFromTime(clipsNow, pointerTime);
            draftRef.current = reorderClips(clipsNow, session.clipId, insertRef.current);
            schedule();
        }
    }, [onScrub, onSeek, schedule, sourceDurations, timeFromClientX]);

    const stopAutoScroll = useCallback(() => {
        if (autoScrollRafRef.current === 0) return;
        window.cancelAnimationFrame(autoScrollRafRef.current);
        autoScrollRafRef.current = 0;
    }, []);

    const begin = useCallback((
        event: ReactPointerEvent,
        kind: TimelineDragKind,
        clip?: VideoTimelineClip,
        clipIndex?: number,
    ) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const target = event.currentTarget as HTMLElement;
        // 即梦播放头不用 pointer capture，靠 window 级监听；片段修剪/重排仍捕获，避免画布缩放丢指针。
        if (kind !== 'seek') {
            try { target.setPointerCapture(event.pointerId); } catch { /* already captured */ }
            captureRef.current = target;
        } else {
            captureRef.current = null;
        }
        cancelledRef.current = false;
        lastClientXRef.current = event.clientX;
        lastShiftRef.current = event.shiftKey;
        autoScrollClockRef.current = { lastTs: 0, edgeSince: 0 };
        sessionRef.current = {
            kind,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            clipId: clip?.id,
            clipIndex,
            moved: false,
        };
        draftRef.current = null;
        insertRef.current = null;
        snapRef.current = null;
        setDragging(kind);
        onHoverTime(null);
        if (clip) onSelectClip(clip.id);
        if (kind === 'seek') {
            onScrubStart?.();
            (onScrub ?? onSeek)(timeFromClientX(event.clientX), true);
        } else if (kind === 'reorder') {
            onSeek(timeFromClientX(event.clientX), true);
        }
        const tickAutoScroll = (ts: number) => {
            if (!sessionRef.current || cancelledRef.current) {
                autoScrollRafRef.current = 0;
                return;
            }
            const session = sessionRef.current;
            const viewport = viewportRef.current;
            const speed = viewport
                ? horizontalAutoScrollSpeed(lastClientXRef.current, viewport.getBoundingClientRect())
                : 0;
            const clock = autoScrollClockRef.current;
            if (speed === 0) {
                clock.edgeSince = 0;
                clock.lastTs = ts;
            } else {
                if (!clock.edgeSince) clock.edgeSince = ts;
                const dt = clock.lastTs ? Math.min(0.05, (ts - clock.lastTs) / 1000) : 0;
                clock.lastTs = ts;
                if (
                    session.moved
                    && ts - clock.edgeSince >= AUTO_SCROLL_ACTIVATE_DELAY_MS
                    && dt > 0
                    && viewport
                ) {
                    viewport.scrollLeft += speed * dt;
                    applyPointer(lastClientXRef.current, lastShiftRef.current);
                }
            }
            autoScrollRafRef.current = window.requestAnimationFrame(tickAutoScroll);
        };
        stopAutoScroll();
        autoScrollRafRef.current = window.requestAnimationFrame(tickAutoScroll);
    }, [applyPointer, onHoverTime, onScrub, onScrubStart, onSeek, onSelectClip, stopAutoScroll, timeFromClientX]);

    const resetSession = useCallback(() => {
        if (rafRef.current !== 0) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
        }
        stopAutoScroll();
        if (captureRef.current && sessionRef.current) {
            try { captureRef.current.releasePointerCapture(sessionRef.current.pointerId); } catch { /* already released */ }
        }
        sessionRef.current = null;
        captureRef.current = null;
        draftRef.current = null;
        insertRef.current = null;
        snapRef.current = null;
        cancelledRef.current = false;
        autoScrollClockRef.current = { lastTs: 0, edgeSince: 0 };
        setDraftClips(null);
        setInsertIndex(null);
        setSnappedTime(null);
        setSnapKind(null);
        setDragging(null);
    }, [stopAutoScroll]);

    useEffect(() => {
        const onMove = (event: PointerEvent) => {
            const session = sessionRef.current;
            if (!session || session.pointerId !== event.pointerId || cancelledRef.current) return;
            lastClientXRef.current = event.clientX;
            lastShiftRef.current = event.shiftKey;
            if (
                Math.abs(event.clientX - session.startX) >= DRAG_CLICK_THRESHOLD_PX
                || Math.abs(event.clientY - session.startY) >= DRAG_CLICK_THRESHOLD_PX
            ) {
                session.moved = true;
                if (session.kind === 'seek' && session.clipId != null) {
                    session.kind = 'reorder';
                    setDragging('reorder');
                }
            }
            applyPointer(event.clientX, event.shiftKey);
        };

        const onUp = (event: PointerEvent) => {
            const session = sessionRef.current;
            if (!session || session.pointerId !== event.pointerId) return;
            if (cancelledRef.current) {
                resetSession();
                return;
            }
            if (rafRef.current !== 0) {
                window.cancelAnimationFrame(rafRef.current);
                rafRef.current = 0;
            }
            stopAutoScroll();

            const isClick = !session.moved;
            const pointerTime = timeFromClientX(event.clientX);
            if (isClick || session.kind === 'seek') {
                onSeek(pointerTime, true);
            } else if ((session.kind === 'start' || session.kind === 'end') && session.clipId && draftRef.current) {
                const clip = draftRef.current.find((item) => item.id === session.clipId);
                if (clip) {
                    onTrimCommit(
                        clip.id,
                        session.kind,
                        session.kind === 'start' ? clip.sourceStart : clip.sourceEnd,
                    );
                }
            } else if (session.kind === 'reorder' && session.clipId && insertRef.current != null) {
                onReorderCommit(session.clipId, insertRef.current);
            }
            resetSession();
        };

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !sessionRef.current) return;
            event.preventDefault();
            cancelledRef.current = true;
            resetSession();
        };

        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            if (rafRef.current !== 0) window.cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
            stopAutoScroll();
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [applyPointer, onReorderCommit, onSeek, onTrimCommit, resetSession, stopAutoScroll, timeFromClientX]);

    return {
        displayClips: draftClips ?? clips,
        insertIndex,
        snappedTime,
        snapKind,
        dragging,
        timeFromClientX,
        beginSeek: (event: ReactPointerEvent, clip?: VideoTimelineClip, clipIndex?: number) => (
            begin(event, 'seek', clip, clipIndex)
        ),
        beginTrim: (event: ReactPointerEvent, clip: VideoTimelineClip, clipIndex: number, edge: 'start' | 'end') => (
            begin(event, edge, clip, clipIndex)
        ),
    };
}
