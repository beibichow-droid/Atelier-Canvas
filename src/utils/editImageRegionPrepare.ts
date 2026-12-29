import type { CropSelection } from '../components/nodes/CropSelectOverlay';
import { buildCropExportMeta } from './cropAspectRatioRecommend';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';

export type EditImageRegionMeta = {
    cropDataUrl: string;
    maskBase64: string;
    maskWidth: number;
    maskHeight: number;
    promptSuffix: string;
    pasteBounds: { x: number; y: number; width: number; height: number };
    apiRatio: string;
};

async function loadImageElement(url: string): Promise<HTMLImageElement> {
    const blob = await getBlobFromUrl(url, { compressForApi: false });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 Canvas');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const dataUrl = canvas.toDataURL('image/png');
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = dataUrl;
    });
}

/** 全图尺寸蒙版：选区内为白（修改），其余为黑（保留） */
function createSelectionMaskBase64(
    naturalWidth: number,
    naturalHeight: number,
    selection: CropSelection,
): string {
    const canvas = document.createElement('canvas');
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建蒙版');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, naturalWidth, naturalHeight);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(selection.x, selection.y, selection.width, selection.height);
    return canvas.toDataURL('image/png').split(',')[1] || '';
}

/**
 * 局部改图：裁剪选区 + 全图蒙版 + 提示词约束（对齐妙绘 selectionOnly 路径）
 */
export async function prepareEditImageRegionForApi(params: {
    sourceUrl: string;
    selection: CropSelection;
    naturalWidth: number;
    naturalHeight: number;
    ratioLabel?: string;
    contextPixels?: number;
    /** 有参考图做替换时：裁剪图用中性底，不把框选内原图内容带给模型 */
    replaceTargetWithRefs?: boolean;
    /** 裁剪和拼回都锁定用户框选矩形，不按模型比例扩框 */
    exactSelection?: boolean;
}): Promise<EditImageRegionMeta> {
    const { sourceUrl, selection, naturalWidth, naturalHeight, ratioLabel, contextPixels = 0, replaceTargetWithRefs = false, exactSelection = false } =
        params;
    const img = await loadImageElement(sourceUrl);
    const sw = img.naturalWidth || naturalWidth;
    const sh = img.naturalHeight || naturalHeight;

    const exactX = Math.max(0, Math.min(Math.max(0, sw - 1), Math.round(selection.x)));
    const exactY = Math.max(0, Math.min(Math.max(0, sh - 1), Math.round(selection.y)));
    const exportMeta = exactSelection
        ? {
            x0: exactX,
            y0: exactY,
            outWidth: Math.max(1, Math.min(sw - exactX, Math.round(selection.width))),
            outHeight: Math.max(1, Math.min(sh - exactY, Math.round(selection.height))),
            targetRatio: ratioLabel && ratioLabel !== 'Auto' ? ratioLabel : undefined,
        }
        : buildCropExportMeta({
            x: selection.x,
            y: selection.y,
            w: selection.width,
            h: selection.height,
            contextPixels,
            sourceWidth: sw,
            sourceHeight: sh,
            targetRatio: ratioLabel && ratioLabel !== 'Auto' ? ratioLabel : undefined,
            snapToRatio: true,
        });

    const { x0, y0, outWidth, outHeight } = exportMeta;
    // 共用发图链要求长边至少 300px。只放大提交图，拼回坐标仍使用原图像素。
    const apiScale = Math.max(1, Math.ceil(300 / Math.max(outWidth, outHeight)));
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = outWidth * apiScale;
    cropCanvas.height = outHeight * apiScale;
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) throw new Error('无法创建裁剪画布');
    if (replaceTargetWithRefs) {
        cropCtx.fillStyle = '#b8b8b8';
        cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
    } else {
        cropCtx.imageSmoothingQuality = 'high';
        cropCtx.drawImage(img, x0, y0, outWidth, outHeight, 0, 0, cropCanvas.width, cropCanvas.height);
    }
    const cropDataUrl = cropCanvas.toDataURL('image/png');

    const maskBase64 = createSelectionMaskBase64(sw, sh, selection);
    const pasteBounds = {
        // 靠近原图边缘时导出区域会被截断，拼回必须使用实际导出的矩形。
        x: x0,
        y: y0,
        width: outWidth,
        height: outHeight,
    };

    const promptSuffix = replaceTargetWithRefs
        ? `
第1张参考图为待替换的局部占位区域（中性底，不含需保留的原图内容）。请用后续参考图（如 @1）的内容完整替换白色蒙版区域，不要保留占位图中的旧物体；输出尺寸、宽高比、构图边界须与第1张一致，不要扩展成整图，不要补出框选外内容。
只修改白色蒙版区域，保持黑色蒙版区域对应的原图内容、构图、透视、画风和无关细节不变。`
        : `
第1张参考图就是用户原始框选区域的精确裁剪图。请只基于这张局部裁剪图进行修改，并且输出必须严格保持与该裁剪图相同的尺寸、相同的宽高比、相同的构图边界与主体位置；不要扩展成整图，不要补出框选区域外的内容。
只修改用户描述中需要修改的内容，保持黑色蒙版区域（非选区）对应的原图内容、构图、透视、画风和无关细节不变。`;

    const apiRatio =
        ratioLabel && ratioLabel !== 'Auto' && ratioLabel !== '自由'
            ? ratioLabel
            : exportMeta.targetRatio || '1:1';

    return {
        cropDataUrl,
        maskBase64,
        maskWidth: sw,
        maskHeight: sh,
        promptSuffix,
        pasteBounds,
        apiRatio,
    };
}
