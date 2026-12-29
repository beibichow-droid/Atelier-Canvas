import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ExtensionImagePayload } from './createExtensionImageCommand';

const eventName = 'jiubanbn-codex-create-gen-image';
type Handler = (payload: ExtensionImagePayload) => void;
type NativeListen = (receive: Handler) => Promise<() => void>;
const listenNative: NativeListen = async receive => {
    const { listen } = await import('@tauri-apps/api/event');
    return listen<ExtensionImagePayload>(eventName, event => receive(event.payload));
};
/** Transport subscription only; document validation remains in the existing input command. */
export function useExtensionImageEvents(handle: Handler, nativeListen: NativeListen = listenNative) {
    const latest = useRef(handle);
    useLayoutEffect(() => { latest.current = handle; }, [handle]);
    const native = Boolean((window as Window & { __TAURI__?: unknown }).__TAURI__);
    useEffect(() => {
        let disposed = false, unlisten: (() => void) | undefined;
        const receive: Handler = payload => { if (!disposed && payload) latest.current(payload); };
        if (native) {
            void nativeListen(receive).then(release => {
                if (disposed) release(); else unlisten = release;
            }).catch(() => { /* Preserve unavailable native transport fallback. */ });
        } else {
            const listener = (event: Event) => receive((event as CustomEvent<ExtensionImagePayload>).detail);
            window.addEventListener(eventName, listener);
            unlisten = () => window.removeEventListener(eventName, listener);
        }
        return () => { disposed = true; unlisten?.(); };
    }, [native, nativeListen]);
}
