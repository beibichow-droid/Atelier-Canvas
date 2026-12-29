import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { persistExtractedFrameForInputImage } from '../../utils/videoFrameExtract';
import { cropImageByRect } from '../../utils/helpers';
import { computeImageCropPlan, type AspectCropPreset, type CropPlan, type CropRect } from './cropGeometry';

export type AspectCropImageProgress = { percent: number; text: string };

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消画幅裁切');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

async function readImageSize(url: string): Promise<{ width: number; height: number }> {
    try {
        const res = await fetch(url);
        if (res.ok) {
            const blob = await res.blob();
            if (blob.size) {
                const bitmap = await createImageBitmap(blob);
                const size = { width: bitmap.width, height: bitmap.height };
                bitmap.close();
                if (size.width > 0 && size.height > 0) return size;
            }
        }
    } catch {
        /* fall through to Image */
    }
    const img = new Image();
    img.crossOrigin = url.startsWith('http') ? 'anonymous' : null;
    await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('图片尺寸无效');
    return { width: img.naturalWidth, height: img.naturalHeight };
}

export async function flipImageBlobHorizontal(blob: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        bitmap.close();
        throw new Error('无法创建画布');
    }
    ctx.setTransform(-1, 0, 0, 1, canvas.width, 0);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const out = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((next) => resolve(next), 'image/png');
    });
    if (!out?.size) throw new Error('镜像导出失败');
    return out;
}

export async function convertAspectCropImage(opts: {
    sourceNode: CanvasNode;
    cropRect: CropRect;
    mirror: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: AspectCropImageProgress) => void;
}): Promise<{ blob: Blob; width: number; height: number; fileName: string; plan: CropPlan }> {
    const { resolveInputImageNodeContentForCrop } = await import('../../utils/globalOssMaterial');
    opts.onProgress?.({ percent: 8, text: '正在准备原图...' });
    const imageUrl = (await resolveInputImageNodeContentForCrop(opts.sourceNode)).trim();
    if (!imageUrl) throw new Error('无法解析图片地址');
    assertAlive(opts.signal);

    opts.onProgress?.({ percent: 22, text: '正在读取图片尺寸...' });
    const meta = await readImageSize(imageUrl);
    const plan = computeImageCropPlan(opts.cropRect, meta, opts.mirror);
    assertAlive(opts.signal);

    opts.onProgress?.({ percent: 48, text: '正在裁剪图片...' });
    const cropped = await cropImageByRect(imageUrl, {
        x: plan.cropX,
        y: plan.cropY,
        w: plan.cropW,
        h: plan.cropH,
    });
    assertAlive(opts.signal);

    let blob: Blob;
    try {
        const res = await fetch(cropped.url);
        if (!res.ok) throw new Error(`无法读取裁剪结果（HTTP ${res.status}）`);
        blob = await res.blob();
    } finally {
        if (cropped.url.startsWith('blob:')) URL.revokeObjectURL(cropped.url);
    }
    if (!blob?.size) throw new Error('裁剪结果为空');

    if (opts.mirror) {
        opts.onProgress?.({ percent: 72, text: '正在水平镜像...' });
        blob = await flipImageBlobHorizontal(blob);
        assertAlive(opts.signal);
    }

    return {
        blob,
        width: plan.outW,
        height: plan.outH,
        fileName: `aspect_cropped_${Date.now()}.png`,
        plan,
    };
}

export async function persistAndPlaceAspectCropImage(opts: {
    blob: Blob;
    width: number;
    height: number;
    sourceNode: CanvasNode;
    preset: AspectCropPreset;
    cropRect: CropRect;
    mirrorHorizontal: boolean;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
}): Promise<string> {
    const persisted = await persistExtractedFrameForInputImage(opts.blob, 'aspect_crop', {
        sourceNodeId: opts.sourceNode.id,
    });
    persisted.settings = {
        ...persisted.settings,
        mediaType: 'image',
        source: 'image_aspect_crop',
        imageAspectCropConfig: {
            preset: opts.preset,
            cropRect: opts.cropRect,
            mirrorHorizontal: opts.mirrorHorizontal,
        },
        sourceNodeId: opts.sourceNode.id,
    };

    const display = calcInputImageNodeDisplaySize(opts.width, opts.height);
    const nodeW = opts.sourceNode.width ?? 300;
    const nodeH = opts.sourceNode.height ?? 200;
    const id = opts.generateId();
    const created = createNode(
        id,
        'input-image',
        (opts.sourceNode.x ?? 0) + nodeW + 24,
        opts.sourceNode.y ?? 0,
        '画幅裁切',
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
}
