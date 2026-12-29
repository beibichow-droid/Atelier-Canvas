import { useCallback, useLayoutEffect, useRef } from 'react';
import type { ChatFile, HistoryItem } from '../../types';
import { buildChatMediaLightboxItem } from '../../utils/chatLocalMedia';
import { canvasPointerEventToWorld } from '../../utils/canvasRenderScale';
import { captureHistoryItemsSendRequest, captureMediaSendRequest } from './mediaSendRequest';
import { createMediaSendRuntime } from './mediaSendRuntime';
import { browserMediaSendServices } from './mediaSendServices';
import type { MediaSendBindings, MediaSendServices } from './mediaSendTypes';

export function useMediaSendActions(bindings: MediaSendBindings, services: MediaSendServices = browserMediaSendServices) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const runtimeRef = useRef<ReturnType<typeof createMediaSendRuntime>>();
    if (!runtimeRef.current) runtimeRef.current = createMediaSendRuntime(() => latest.current, services);
    const runtime = runtimeRef.current;
    useLayoutEffect(() => {
        runtime.activate();
        const unsubscribe = bindings.document.subscribe(runtime.cancel);
        return () => { unsubscribe(); runtime.dispose(); };
    }, [bindings.document, runtime]);
    const send = useCallback(async (urls: string[], fromLightbox: boolean) => {
        const r = latest.current, view = r.viewRef.current;
        const world = canvasPointerEventToWorld(window.innerWidth / 2, window.innerHeight / 2, view, r.canvasRef.current)
            ?? { x: -view.x / view.zoom, y: -view.y / view.zoom };
        await runtime.send(captureMediaSendRequest(urls, fromLightbox ? r.lightboxItem : null, r.nodesRef.current, world));
    }, [runtime]);
    const sendFromLightbox = useCallback((urls: string[]) => send(urls, true), [send]);
    const sendFromChat = useCallback((urls: string[]) => send(urls, false), [send]);
    const sendHistoryItems = useCallback(async (items: HistoryItem[]) => {
        const r = latest.current, view = r.viewRef.current;
        const world = canvasPointerEventToWorld(window.innerWidth / 2, window.innerHeight / 2, view, r.canvasRef.current)
            ?? { x: -view.x / view.zoom, y: -view.y / view.zoom };
        return runtime.send(captureHistoryItemsSendRequest(items, world));
    }, [runtime]);
    const closeLightbox = useCallback(() => {
        const r = latest.current;
        r.setLightboxItem(null); r.setLightboxOpen(false); r.setIsCanvasFullscreen(false);
        // Synchronous notification cannot arrive late and close a newly opened preview.
        try { services.notifyClosed(); } catch (error) { services.report(error); }
    }, [services]);
    const openChatMedia = useCallback((file: ChatFile, displaySrc: string) => {
        const item = buildChatMediaLightboxItem(file, displaySrc);
        if (!item.url) return;
        latest.current.setLightboxItem(item); latest.current.setLightboxOpen(true);
    }, []);
    return { sendFromLightbox, sendFromChat, sendHistoryItems, closeLightbox, openChatMedia };
}
