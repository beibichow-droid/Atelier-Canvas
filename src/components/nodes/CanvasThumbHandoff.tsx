import { useLayoutEffect, useRef, useState } from 'react';
import { getCanvasThumbSnapshot } from '../../utils/canvasThumbSnapshot';
import { runAfterCanvasImageDecoded } from '../../utils/canvasMediaReveal';

/** 轻壳卸载后保留已绘制的画面，接替它的 img 解码完成才撤掉。 */
export function CanvasThumbHandoff({ snapshotKey }: { snapshotKey: string }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [ready, setReady] = useState(false);
    const snapshot = getCanvasThumbSnapshot(snapshotKey);
    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !snapshot) return;
        canvas.width = snapshot.width;
        canvas.height = snapshot.height;
        canvas.getContext('2d', { alpha: false, willReadFrequently: true })?.drawImage(snapshot, 0, 0);
        const image = canvas.parentElement?.querySelector('img');
        if (!image) return;
        let cancelled = false;
        let cancelDecode: (() => void) | undefined;
        const finish = () => { if (!cancelled) setReady(true); };
        const loaded = () => {
            if (!image.complete || !image.naturalWidth) return;
            cancelDecode?.();
            cancelDecode = runAfterCanvasImageDecoded(image, finish);
        };
        image.addEventListener('load', loaded);
        image.addEventListener('error', finish);
        loaded();
        return () => {
            cancelled = true;
            cancelDecode?.();
            image.removeEventListener('load', loaded);
            image.removeEventListener('error', finish);
        };
    }, [snapshot, ready]);
    return snapshot && !ready ? <canvas ref={canvasRef} data-canvas-thumb-handoff="" aria-hidden
        className="absolute inset-0 h-full w-full pointer-events-none" /> : null;
}
