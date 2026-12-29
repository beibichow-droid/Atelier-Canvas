import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { persistExtractedFrameForInputImage } from '../../utils/videoFrameExtract';
import { ensureCutoutSourceBlob } from '../imageCutout/cutoutCore';
import { describeLocalInferenceFailure, loadOriginCleanImageBlob } from '../../utils/originCleanImage';
import { beginMattingJob, endMattingJob, isMattingSessionReady, matteImageFrame } from './mattingWorkerClient';
import { loadMattingModelBytes, pickMattingBackend } from './loadMattingModel';

type MattingProgress = { percent: number; text: string };

async function loadImageBitmap(url: string): Promise<ImageBitmap> {
    try {
        const blob = await ensureCutoutSourceBlob(await loadOriginCleanImageBlob(url));
        return await createImageBitmap(blob);
    } catch (error) {
        throw new Error(describeLocalInferenceFailure(error, '源图片读取失败，请检查网络后重试'));
    }
}

async function rgbaToPng(rgba: Uint8ClampedArray<ArrayBuffer>, w: number, h: number): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建抠图画布');
    ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => {
        if (typeof canvas.toBlob === 'function') {
            canvas.toBlob((next) => resolve(next), 'image/png');
            return;
        }
        resolve(null);
    });
    if (blob?.size) return blob;
    const dataUrl = canvas.toDataURL('image/png');
    const fallback = await (await fetch(dataUrl)).blob();
    if (!fallback.size) throw new Error('抠图导出失败');
    return fallback;
}

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消抠图');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

export async function runLocalMattingToNode(opts: {
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    signal?: AbortSignal;
    onProgress?: (progress: MattingProgress) => void;
}): Promise<string> {
    const { resolveInputImageNodeContentForCrop } = await import('../../utils/globalOssMaterial');
    opts.onProgress?.({ percent: 4, text: '正在准备抠图模型...' });
    const imageUrl = (await resolveInputImageNodeContentForCrop(opts.sourceNode)).trim();
    if (!imageUrl) throw new Error('无法解析图片地址');
    assertAlive(opts.signal);

    try {
        const backend = await pickMattingBackend();
        const model = isMattingSessionReady()
            ? undefined
            : { bytes: (await loadMattingModelBytes(backend, opts.onProgress, opts.signal)).slice(), backend };
        assertAlive(opts.signal);
        opts.onProgress?.({
            percent: 28,
            text: isMattingSessionReady() ? '复用已加载的抠图模型' : '正在初始化推理引擎...',
        });
        await beginMattingJob(model);
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 40, text: '正在读取源图片...' });
        const bitmap = await loadImageBitmap(imageUrl);
        const srcW = bitmap.width;
        const srcH = bitmap.height;
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 62, text: '正在抠图推理...' });
        const result = await matteImageFrame(bitmap);
        const outW = srcW || result.width;
        const outH = srcH || result.height;
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 82, text: '正在导出抠图...' });
        const blob = await rgbaToPng(result.rgba, outW, outH);
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 90, text: '正在保存抠图...' });
        const persisted = await persistExtractedFrameForInputImage(blob, 'cutout', {
            sourceNodeId: opts.sourceNode.id,
        });
        persisted.settings = {
            ...persisted.settings,
            mediaType: 'image',
            source: 'image_cutout',
            imageSize: `${outW}×${outH}`,
        };

        const nodeW = opts.sourceNode.width ?? 300;
        const nodeH = opts.sourceNode.height ?? 200;
        const display = calcInputImageNodeDisplaySize(outW, outH);
        const id = opts.generateId();
        const created = createNode(
            id,
            'input-image',
            (opts.sourceNode.x ?? 0) + nodeW + 24,
            opts.sourceNode.y ?? 0,
            'Apple 抠图',
            persisted.settings,
            opts.nodes || [],
        );
        opts.setNodes((prev) => [
            ...prev,
            {
                ...created,
                content: persisted.content,
                width: display.width || nodeW,
                height: display.height || nodeH,
                settings: {
                    ...created.settings,
                    ...persisted.settings,
                    mediaType: 'image',
                },
            },
        ]);
        opts.setSelectedNodeId?.(id);
        return id;
    } finally {
        endMattingJob().catch(() => {});
    }
}
