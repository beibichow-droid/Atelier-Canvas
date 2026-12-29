import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { persistExtractedFrameForInputImage } from '../../utils/videoFrameExtract';
import { ensureCutoutSourceBlob } from '../imageCutout/cutoutCore';
import { describeLocalInferenceFailure, loadOriginCleanImageBlob } from '../../utils/originCleanImage';
import { beginDepthJob, endDepthJob, estimateDepthFrame, isDepthSessionReady } from './depthWorkerClient';
import { loadDepthModelBytes, pickDepthBackend } from './loadDepthModel';

async function loadImageBitmap(url: string): Promise<ImageBitmap> {
    try {
        const blob = await ensureCutoutSourceBlob(await loadOriginCleanImageBlob(url));
        return await createImageBitmap(blob);
    } catch (error) {
        throw new Error(describeLocalInferenceFailure(error, '源图片读取失败，请检查网络后重试'));
    }
}

async function depthRgbaToPng(
    rgba: Uint8ClampedArray<ArrayBuffer>,
    srcW: number,
    srcH: number,
    depthW: number,
    depthH: number,
): Promise<Blob> {
    const src = document.createElement('canvas');
    src.width = depthW;
    src.height = depthH;
    const srcCtx = src.getContext('2d');
    if (!srcCtx) throw new Error('无法创建深度画布');
    srcCtx.putImageData(new ImageData(rgba, depthW, depthH), 0, 0);
    const out = document.createElement('canvas');
    out.width = srcW;
    out.height = srcH;
    const outCtx = out.getContext('2d');
    if (!outCtx) throw new Error('无法创建输出画布');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(src, 0, 0, srcW, srcH);
    const blob = await new Promise<Blob | null>((resolve) => {
        if (typeof out.toBlob === 'function') {
            out.toBlob((next) => resolve(next), 'image/png');
            return;
        }
        resolve(null);
    });
    if (blob?.size) return blob;
    const dataUrl = out.toDataURL('image/png');
    const res = await fetch(dataUrl);
    const fallback = await res.blob();
    if (!fallback.size) throw new Error('深度图导出失败');
    return fallback;
}

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消深度转换');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

export async function runImageDepthToNode(opts: {
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    signal?: AbortSignal;
    onProgress?: (progress: { percent: number; text: string }) => void;
}): Promise<string> {
    const { resolveInputImageNodeContentForCrop } = await import('../../utils/globalOssMaterial');
    opts.onProgress?.({ percent: 4, text: '正在准备深度模型...' });
    const imageUrl = (await resolveInputImageNodeContentForCrop(opts.sourceNode)).trim();
    if (!imageUrl) throw new Error('无法解析图片地址');
    assertAlive(opts.signal);

    try {
        const backend = await pickDepthBackend();
        const model = isDepthSessionReady()
            ? undefined
            : { bytes: (await loadDepthModelBytes(backend, opts.onProgress, opts.signal)).slice(), backend };
        assertAlive(opts.signal);
        opts.onProgress?.({
            percent: 28,
            text: isDepthSessionReady() ? '复用已加载的深度模型' : '正在初始化推理引擎...',
        });
        await beginDepthJob({ invert: false, smooth: false }, undefined, model);
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 40, text: '正在读取源图片...' });
        const bitmap = await loadImageBitmap(imageUrl);
        const srcW = bitmap.width;
        const srcH = bitmap.height;
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 62, text: '正在深度推理...' });
        const depth = await estimateDepthFrame(bitmap);
        const outW = srcW || depth.width;
        const outH = srcH || depth.height;
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 82, text: '正在导出深度图...' });
        const blob = await depthRgbaToPng(depth.rgba, outW, outH, depth.width, depth.height);
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 90, text: '正在保存深度图...' });
        const persisted = await persistExtractedFrameForInputImage(blob, 'depth', {
            sourceNodeId: opts.sourceNode.id,
        });
        persisted.settings = {
            ...persisted.settings,
            mediaType: 'image',
            source: 'image_depth',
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
            '深度图',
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
        endDepthJob().catch(() => {});
    }
}
