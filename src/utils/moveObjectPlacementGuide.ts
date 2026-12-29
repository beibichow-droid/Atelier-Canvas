import {
    computeContainedTargetRect01,
    computeMoveObjectPasteFeatherPx,
    type MoveObjectPoint01,
    type MoveObjectRect01,
} from '../types/moveObject';

export interface MoveObjectPlacementGuideSpec {
    sourceRect01: MoveObjectRect01;
    targetRect01: MoveObjectRect01;
    lassoPoints01?: MoveObjectPoint01[];
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

function rect01ToPixels(rect: MoveObjectRect01, width: number, height: number): {
    x: number;
    y: number;
    w: number;
    h: number;
} {
    const x0 = clamp01(rect.x) * width;
    const y0 = clamp01(rect.y) * height;
    const x1 = clamp01(rect.x + Math.max(0, rect.w)) * width;
    const y1 = clamp01(rect.y + Math.max(0, rect.h)) * height;
    return {
        x: x0,
        y: y0,
        w: Math.max(1, x1 - x0),
        h: Math.max(1, y1 - y0),
    };
}

/**
 * 将源套索上的一个归一化点，按源框到目标框的仿射关系映射到最终画布坐标。
 * 保留为纯函数，便于对“移动后到底落在哪里”做确定性测试。
 */
export function mapMoveObjectPointToTarget01(
    point: MoveObjectPoint01,
    sourceRect: MoveObjectRect01,
    targetRect: MoveObjectRect01,
): MoveObjectPoint01 {
    const u = sourceRect.w > 0 ? (point.x - sourceRect.x) / sourceRect.w : 0;
    const v = sourceRect.h > 0 ? (point.y - sourceRect.y) / sourceRect.h : 0;
    return {
        x: clamp01(targetRect.x + u * targetRect.w),
        y: clamp01(targetRect.y + v * targetRect.h),
    };
}

const decodeImageBlob = async (
    blob: Blob,
): Promise<{ image: CanvasImageSource; width: number; height: number; dispose: () => void }> => {
    if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(blob);
        return {
            image: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            dispose: () => bitmap.close(),
        };
    }

    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('无法解码移动对象定位图的源图片'));
        image.src = objectUrl;
    });
    return {
        image,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        dispose: () => URL.revokeObjectURL(objectUrl),
    };
};

function traceMappedLasso(
    ctx: CanvasRenderingContext2D,
    lasso: MoveObjectPoint01[],
    source: MoveObjectRect01,
    dest: MoveObjectRect01,
    width: number,
    height: number,
) {
    ctx.beginPath();
    lasso.forEach((point, index) => {
        const mapped = mapMoveObjectPointToTarget01(point, source, dest);
        const x = mapped.x * width;
        const y = mapped.y * height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.closePath();
}

function createBlurredCopy(
    source: CanvasImageSource,
    width: number,
    height: number,
    radiusPx: number,
): HTMLCanvasElement | null {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = `blur(${Math.max(1, Math.round(radiusPx))}px)`;
    ctx.drawImage(source, 0, 0, width, height);
    ctx.filter = 'none';
    return canvas;
}

/**
 * 源区用模糊背景填回，看起来像已经清掉主体；不要画色框/斜线/文字。
 * 写实模型会把定位图上的橙框、蓝虚线当成画面内容画进成图。
 */
function fillSourcePhotographically(
    ctx: CanvasRenderingContext2D,
    blurred: CanvasImageSource,
    width: number,
    height: number,
    drawPath: () => void,
) {
    ctx.save();
    drawPath();
    ctx.clip();
    ctx.drawImage(blurred, 0, 0, width, height);
    ctx.restore();
}

function createSoftSubjectMask(
    width: number,
    height: number,
    destPx: { x: number; y: number; w: number; h: number },
    featherPx: number,
    drawHardPath?: (ctx: CanvasRenderingContext2D) => void,
): HTMLCanvasElement | null {
    const mask = document.createElement('canvas');
    mask.width = width;
    mask.height = height;
    const mctx = mask.getContext('2d');
    if (!mctx) return null;
    mctx.fillStyle = '#fff';
    const inset = Math.max(2, Math.round(featherPx * 0.55));
    if (drawHardPath) {
        drawHardPath(mctx);
        mctx.fill();
    } else {
        const cx = destPx.x + destPx.w / 2;
        const cy = destPx.y + destPx.h / 2;
        const rx = Math.max(1, destPx.w / 2 - inset);
        const ry = Math.max(1, destPx.h / 2 - inset);
        mctx.beginPath();
        mctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        mctx.fill();
    }

    if (featherPx <= 0) return mask;
    const blurred = document.createElement('canvas');
    blurred.width = width;
    blurred.height = height;
    const bctx = blurred.getContext('2d');
    if (!bctx) return mask;
    bctx.filter = `blur(${Math.max(1, Math.round(featherPx))}px)`;
    bctx.drawImage(mask, 0, 0);
    bctx.filter = 'none';
    return blurred;
}

function pasteSubjectWithSoftEdge(
    ctx: CanvasRenderingContext2D,
    image: CanvasImageSource,
    sourcePx: { x: number; y: number; w: number; h: number },
    destPx: { x: number; y: number; w: number; h: number },
    width: number,
    height: number,
    featherPx: number,
    drawHardPath?: (clipCtx: CanvasRenderingContext2D) => void,
) {
    const layer = document.createElement('canvas');
    layer.width = width;
    layer.height = height;
    const lctx = layer.getContext('2d');
    if (!lctx) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(destPx.x, destPx.y, destPx.w, destPx.h);
        ctx.clip();
        ctx.drawImage(
            image,
            sourcePx.x,
            sourcePx.y,
            sourcePx.w,
            sourcePx.h,
            destPx.x,
            destPx.y,
            destPx.w,
            destPx.h,
        );
        ctx.restore();
        return;
    }

    lctx.imageSmoothingEnabled = true;
    lctx.imageSmoothingQuality = 'high';
    lctx.drawImage(
        image,
        sourcePx.x,
        sourcePx.y,
        sourcePx.w,
        sourcePx.h,
        destPx.x,
        destPx.y,
        destPx.w,
        destPx.h,
    );
    const mask = createSoftSubjectMask(width, height, destPx, featherPx, drawHardPath);
    if (mask) {
        lctx.globalCompositeOperation = 'destination-in';
        lctx.drawImage(mask, 0, 0);
        lctx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(layer, 0, 0);
}

/**
 * 生成与原图同坐标系的不透明定位图：底图是原图，源区用模糊背景清掉主体，
 * 再按原比例把主体居中贴进目标位置。不绘制任何色框、虚线、斜线或标签——
 * 写实/产品图模型会把这些 UI 叠加当成画面内容输出。
 */
export async function buildMoveObjectPlacementGuideDataUrl(
    sourceBlob: Blob,
    spec: MoveObjectPlacementGuideSpec,
    maxDimension = 2048,
): Promise<string> {
    const decoded = await decodeImageBlob(sourceBlob);
    try {
        const sourceWidth = Math.max(1, decoded.width);
        const sourceHeight = Math.max(1, decoded.height);
        const safeMaxDimension = Math.max(256, Math.min(4096, Math.round(maxDimension)));
        const scale = Math.min(1, safeMaxDimension / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('浏览器不支持 Canvas 2D，无法生成移动对象定位图');

        const source = spec.sourceRect01;
        const target = spec.targetRect01;
        const pasteTarget = computeContainedTargetRect01(source, target);
        const sourcePx = rect01ToPixels(source, sourceWidth, sourceHeight);
        const destPx = rect01ToPixels(pasteTarget, width, height);
        const sourceBoxPx = rect01ToPixels(source, width, height);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(decoded.image, 0, 0, width, height);

        const blurRadius = Math.max(14, Math.round(Math.min(width, height) * 0.042));
        const blurred = createBlurredCopy(decoded.image, width, height, blurRadius);

        const lasso = (spec.lassoPoints01 || []).filter(
            (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
        );
        const drawSourcePath = () => {
            if (lasso.length >= 3) {
                traceMappedLasso(ctx, lasso, source, source, width, height);
            } else {
                ctx.beginPath();
                ctx.rect(sourceBoxPx.x, sourceBoxPx.y, sourceBoxPx.w, sourceBoxPx.h);
            }
        };

        if (blurred) {
            fillSourcePhotographically(ctx, blurred, width, height, drawSourcePath);
        } else {
            ctx.save();
            drawSourcePath();
            ctx.clip();
            ctx.fillStyle = 'rgba(0,0,0,0.08)';
            ctx.fillRect(0, 0, width, height);
            ctx.restore();
        }

        const scaleFactor = Math.min(
            destPx.w / Math.max(1, sourceBoxPx.w),
            destPx.h / Math.max(1, sourceBoxPx.h),
        );
        const featherPx = computeMoveObjectPasteFeatherPx(destPx.w, destPx.h, scaleFactor);
        pasteSubjectWithSoftEdge(
            ctx,
            decoded.image,
            sourcePx,
            destPx,
            width,
            height,
            featherPx,
            lasso.length >= 3
                ? (clipCtx) => traceMappedLasso(clipCtx, lasso, source, pasteTarget, width, height)
                : undefined,
        );

        return canvas.toDataURL('image/jpeg', 0.92);
    } finally {
        decoded.dispose();
    }
}
