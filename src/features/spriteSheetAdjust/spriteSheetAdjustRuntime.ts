import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import type { SpriteDraft } from './spriteSheetAdjust';
import type { SpriteRequest } from './spriteSheetAdjust.worker';

// One source blob per mounted tool; decoding and all pixel work stay inside the cancellable Worker.
export function createSpriteRunner() {
    let key = '', source: Promise<Blob> | null = null;
    return async function run<T>(draft: SpriteDraft, mode: SpriteRequest['mode'], signal: AbortSignal, extra: { index?: number; point?: { x: number; y: number }; progress?: (n: number) => void } = {}): Promise<T> {
        signal.throwIfAborted(); if (!draft.source) throw new Error('请先添加角色序列图。');
        const next = JSON.stringify(draft.source); if (key !== next || !source) { key = next; source = matteOriginalBlob(draft.source); }
        let blob: Blob;
        try { blob = await source; } catch (error) { if (key === next) source = null; throw error; }
        signal.throwIfAborted();
        return new Promise((resolve, reject) => {
            const worker = new Worker(new URL('./spriteSheetAdjust.worker.ts', import.meta.url), { type: 'module' });
            const dispose = () => { worker.terminate(); signal.removeEventListener('abort', cancel); }, cancel = () => { dispose(); reject(new DOMException('已停止序列图处理。', 'AbortError')); };
            signal.addEventListener('abort', cancel, { once: true }); worker.onerror = () => { dispose(); reject(new Error('序列图处理失败，请检查原图与尺寸。')); };
            worker.onmessage = event => { if (typeof event.data.progress === 'number') { extra.progress?.(event.data.progress); return; } dispose(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); };
            worker.postMessage({ draft, source: blob, mode, index: extra.index, point: extra.point } satisfies SpriteRequest);
        });
    };
}
