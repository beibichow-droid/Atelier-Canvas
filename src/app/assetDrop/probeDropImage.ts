/** A failed or stalled image must not leave a drop transaction pending forever. */
export function probeDropImage(content: string, signal: AbortSignal, timeoutMs = 15000): Promise<{ w: number; h: number } | null> {
    if (signal.aborted) return Promise.resolve(null);
    return new Promise(resolve => {
        const image = new Image();
        let done = false, timer: ReturnType<typeof setTimeout>;
        const finish = (size: { w: number; h: number } | null) => {
            if (done) return;
            done = true; clearTimeout(timer);
            image.onload = image.onerror = null;
            signal.removeEventListener('abort', abort);
            // This Image is a private dimensions probe, not a shared displayed/blob asset.
            image.src = '';
            resolve(size);
        };
        const abort = () => finish(null);
        image.onload = () => {
            const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
            finish(w > 0 && h > 0 ? { w, h } : null);
        };
        image.onerror = () => finish(null);
        signal.addEventListener('abort', abort, { once: true });
        timer = setTimeout(abort, timeoutMs);
        image.src = content;
    });
}
