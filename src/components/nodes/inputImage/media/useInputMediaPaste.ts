import { useEffect, useRef } from 'react';
import { takeClipboardMedia, type ClipboardMedia } from './clipboardImport';

export function useInputMediaPaste(selected: boolean, importMedia: (payload: ClipboardMedia) => Promise<void>) {
    const latest = useRef({ selected, importMedia }); latest.current = { selected, importMedia };
    useEffect(() => {
        const paste = (event: ClipboardEvent) => {
            if (!latest.current.selected) return;
            const payload = takeClipboardMedia(event);
            if (!payload) return;
            // Claim before any await: other selected nodes and canvas listeners must not duplicate this paste.
            event.preventDefault(); event.stopPropagation();
            void latest.current.importMedia(payload);
        };
        window.addEventListener('paste', paste);
        return () => window.removeEventListener('paste', paste);
    }, []);
}
