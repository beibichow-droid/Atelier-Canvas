import { getStudioView, isStudioShellActive } from '../app/studioShell/studioShellStore';

/** Hidden canvases must not consume another workspace's native drop/paste events. */
export function canCanvasReceiveMediaEvent(event: { defaultPrevented: boolean; target: EventTarget | null }): boolean {
    if (event.defaultPrevented || (isStudioShellActive() && getStudioView() !== 'canvas')) return false;
    const target = event.target as Element | null;
    return !target?.closest?.('[data-chat-file-drop-zone], [data-studio-workspace], [data-node-file-drop-zone]');
}
