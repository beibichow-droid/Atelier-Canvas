/**
 * 智能扩图：生成扩展画布 + 蒙版
 * 合成图 = 更大画布、原图居中、扩展区黑色；蒙版 = 白=扩展区（AI 重绘），黑=原图（保留）
 * 与现有 edits API 的「白=修改、黑=保留」一致
 */

function ratioToAspect(ratio: string): number {
    const map: Record<string, number> = {
        '1:1': 1,
        '16:9': 16 / 9,
        '9:16': 9 / 16,
        '4:3': 4 / 3,
        '3:4': 3 / 4,
        '3:2': 3 / 2,
        '2:3': 2 / 3,
        '21:9': 21 / 9,
    };
    return map[ratio] ?? 1;
}

/** 固定比例时的扩展锚点：原图在画布中的位置，决定向哪一侧扩展 */
export type ExpandAnchor = 'center' | 'top' | 'bottom' | 'left' | 'right';

function applyAnchor(targetW: number, targetH: number, origW: number, origH: number, anchor?: ExpandAnchor): { offsetX: number; offsetY: number } {
    const anchorVal = anchor || 'center';
    let offsetX: number;
    let offsetY: number;
    switch (anchorVal) {
        case 'top':
            offsetX = Math.round((targetW - origW) / 2);
            offsetY = 0;
            break;
        case 'bottom':
            offsetX = Math.round((targetW - origW) / 2);
            offsetY = targetH - origH;
            break;
        case 'left':
            offsetX = 0;
            offsetY = Math.round((targetH - origH) / 2);
            break;
        case 'right':
            offsetX = targetW - origW;
            offsetY = Math.round((targetH - origH) / 2);
            break;
        default:
            offsetX = Math.round((targetW - origW) / 2);
            offsetY = Math.round((targetH - origH) / 2);
    }
    return { offsetX, offsetY };
}

/** 原图在可扩展范围内的位置比例：0=贴左/上，0.5=居中，1=贴右/下 */
function applyCustomOffset(
    targetW: number,
    targetH: number,
    origW: number,
    origH: number,
    sourceOffsetXRatio?: number,
    sourceOffsetYRatio?: number,
): { offsetX: number; offsetY: number } {
    const rangeX = Math.max(0, targetW - origW);
    const rangeY = Math.max(0, targetH - origH);
    const xRatio = sourceOffsetXRatio ?? 0.5;
    const yRatio = sourceOffsetYRatio ?? 0.5;
    return {
        offsetX: Math.round(rangeX * xRatio),
        offsetY: Math.round(rangeY * yRatio),
    };
}

function resolveExpandOffset(
    targetW: number,
    targetH: number,
    origW: number,
    origH: number,
    isOriginalRatio: boolean,
    anchor?: ExpandAnchor,
    sourceOffsetXRatio?: number,
    sourceOffsetYRatio?: number,
): { offsetX: number; offsetY: number } {
    if (sourceOffsetXRatio != null || sourceOffsetYRatio != null) {
        return applyCustomOffset(targetW, targetH, origW, origH, sourceOffsetXRatio, sourceOffsetYRatio);
    }
    return applyAnchor(targetW, targetH, origW, origH, isOriginalRatio ? undefined : (anchor || 'center'));
}

/** 供视窗预览用：根据原图尺寸、比例、缩放计算扩展画布尺寸与原图偏移；支持自由 W/H 倍数与扩展方向锚点 */
export function getExpandLayout(
    origW: number,
    origH: number,
    targetRatio: string,
    scale: number = 1.5,
    scaleW?: number,
    scaleH?: number,
    anchor?: ExpandAnchor,
    sourceOffsetXRatio?: number,
    sourceOffsetYRatio?: number,
): { targetW: number; targetH: number; offsetX: number; offsetY: number } {
    const isOriginalRatio = !targetRatio || targetRatio === '原比例' || targetRatio === 'Auto';
    let targetW: number;
    let targetH: number;
    if (isOriginalRatio) {
        if (scaleW != null && scaleH != null) {
            const w = Math.max(1, Math.min(5, scaleW));
            const h = Math.max(1, Math.min(5, scaleH));
            targetW = Math.round(origW * w);
            targetH = Math.round(origH * h);
        } else {
            const mult = Math.max(1.1, Math.min(5, scale));
            targetW = Math.round(origW * mult);
            targetH = Math.round(origH * mult);
        }
    } else {
        const aspect = ratioToAspect(targetRatio);
        targetH = Math.max(origH, Math.ceil(origW / aspect));
        targetW = Math.round(targetH * aspect);
        if (targetW < origW) {
            targetW = origW;
            targetH = Math.max(origH, Math.ceil(origW / aspect));
        }
        const mult = Math.max(1, Math.min(5, scale));
        targetW = Math.round(targetW * mult);
        targetH = Math.round(targetH * mult);
    }
    const { offsetX, offsetY } = resolveExpandOffset(
        targetW,
        targetH,
        origW,
        origH,
        isOriginalRatio,
        anchor,
        sourceOffsetXRatio,
        sourceOffsetYRatio,
    );
    return { targetW, targetH, offsetX, offsetY };
}

export type JimengOutpaintFrame = {
    targetW: number;
    targetH: number;
    offsetX: number;
    offsetY: number;
    top: number;
    right: number;
    bottom: number;
    left: number;
    outputWidth: number;
    outputHeight: number;
};

/** 即梦扩图：把当前外框换算成相对原图的四边比例 + 输出像素 */
export function getJimengOutpaintFrame(
    origW: number,
    origH: number,
    targetRatio: string,
    scale: number = 1.5,
    scaleW?: number,
    scaleH?: number,
    sourceOffsetXRatio?: number,
    sourceOffsetYRatio?: number,
): JimengOutpaintFrame {
    const layout = getExpandLayout(
        origW,
        origH,
        targetRatio,
        scale,
        scaleW,
        scaleH,
        undefined,
        sourceOffsetXRatio,
        sourceOffsetYRatio,
    );
    const left = origW > 0 ? layout.offsetX / origW : 0;
    const top = origH > 0 ? layout.offsetY / origH : 0;
    const right = origW > 0 ? (layout.targetW - origW - layout.offsetX) / origW : 0;
    const bottom = origH > 0 ? (layout.targetH - origH - layout.offsetY) / origH : 0;
    return {
        ...layout,
        top,
        right,
        bottom,
        left,
        outputWidth: layout.targetW,
        outputHeight: layout.targetH,
    };
}

export function buildJimengOutpaintPrompt(
    userPrompt: string,
    frame: Pick<JimengOutpaintFrame, 'top' | 'right' | 'bottom' | 'left'>,
): string {
    const geo = `向外扩展画面。原图保留在输出画布内，相对原图的扩展量为上 ${frame.top.toFixed(3)}、下 ${frame.bottom.toFixed(3)}、左 ${frame.left.toFixed(3)}、右 ${frame.right.toFixed(3)}。保持原图主体与风格不变，只补全扩展区域。`;
    const base = userPrompt.trim();
    return base ? `${base}\n\n${geo}` : `基于原图自然扩展画面，保持风格一致。${geo}`;
}

export function probeExpandImageNaturalSize(url: string): Promise<{ w: number; h: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const src = String(url || '');
        if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
        img.onload = () => {
            const w = img.naturalWidth;
            const h = img.naturalHeight;
            if (w <= 0 || h <= 0) reject(new Error('图片尺寸无效'));
            else resolve({ w, h });
        };
        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = src;
    });
}

/** 即梦 / Seedream 自定义宽高：16 对齐，并压进常见 API 范围 */
export function snapJimengExpandOutputSize(
    outputWidth: number,
    outputHeight: number,
): { width: number; height: number } {
    const snap = (n: number) => Math.max(16, Math.round(n / 16) * 16);
    let width = snap(outputWidth);
    let height = snap(outputHeight);
    const minSide = 512;
    const maxSide = 4096;
    const maxPixels = 4096 * 4096;
    const scaleDown = Math.min(1, maxSide / width, maxSide / height, Math.sqrt(maxPixels / (width * height)));
    if (scaleDown < 1) {
        width = snap(width * scaleDown);
        height = snap(height * scaleDown);
    }
    if (width < minSide || height < minSide) {
        const scaleUp = Math.max(minSide / width, minSide / height);
        width = snap(width * scaleUp);
        height = snap(height * scaleUp);
    }
    return { width, height };
}

/** 把即梦扩图的目标像素写进 Seedream 请求体 */
export function applyJimengExpandOutputSize(
    payload: FormData | Record<string, unknown>,
    outputWidth: number,
    outputHeight: number,
): string {
    const snapped = snapJimengExpandOutputSize(outputWidth, outputHeight);
    const size = `${snapped.width}x${snapped.height}`;
    if (payload instanceof FormData) {
        payload.set('size', size);
        return size;
    }
    payload.size = size;
    const parameters = payload.parameters;
    if (parameters && typeof parameters === 'object') {
        (parameters as Record<string, unknown>).size = size;
    }
    if (typeof payload.prompt === 'string' && payload.prompt.trim() && !payload.prompt.includes(size)) {
        payload.prompt = `${payload.prompt.trim()}\n\n请生成输出尺寸为 ${size} 的图片。`;
    }
    return size;
}

export interface ExpandResult {
    compositeBlob: Blob;
    maskBase64: string;
    width: number;
    height: number;
}

/**
 * 创建扩图用合成图与蒙版
 * @param originalImageUrl 原图 URL（blob/data/http）
 * @param targetRatio 目标比例，如 '16:9' / '9:16' / '4:3' / '3:4' / '1:1'；'原比例' 则按原图比例四周均匀扩展
 * @param scale 仅当 targetRatio 为「原比例」且未传 scaleW/scaleH 时生效，统一扩展倍数（默认 1.5）
 * @param scaleW 原比例时宽度倍数（1~5），与 scaleH 同时传入则优先于 scale
 * @param scaleH 原比例时高度倍数（1~5）
 * @param anchor 固定比例时扩展方向：原图在画布中的位置（center/top/bottom/left/right），决定向哪一侧扩展
 * @param sourceOffsetXRatio 原图横向位置比例（0~1），与 ExpandModal 主体拖拽一致
 * @param sourceOffsetYRatio 原图纵向位置比例（0~1），与 ExpandModal 主体拖拽一致
 */
export function createExpandCanvasAndMask(
    originalImageUrl: string,
    targetRatio: string,
    scale: number = 1.5,
    scaleW?: number,
    scaleH?: number,
    anchor?: ExpandAnchor,
    sourceOffsetXRatio?: number,
    sourceOffsetYRatio?: number,
): Promise<ExpandResult> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';

        img.onload = () => {
            const origW = img.naturalWidth;
            const origH = img.naturalHeight;
            if (origW <= 0 || origH <= 0) {
                reject(new Error('图片尺寸无效'));
                return;
            }

            let targetW: number;
            let targetH: number;
            const isOriginalRatio = !targetRatio || targetRatio === '原比例' || targetRatio === 'Auto';

            if (isOriginalRatio) {
                if (scaleW != null && scaleH != null) {
                    const w = Math.max(1, Math.min(5, scaleW));
                    const h = Math.max(1, Math.min(5, scaleH));
                    targetW = Math.round(origW * w);
                    targetH = Math.round(origH * h);
                } else {
                    const mult = Math.max(1.1, Math.min(5, scale));
                    targetW = Math.round(origW * mult);
                    targetH = Math.round(origH * mult);
                }
            } else {
                const aspect = ratioToAspect(targetRatio);
                // 最小画布：包含原图且满足目标比例；再按 scale 放大；偏移由 anchor 决定
                targetH = Math.max(origH, Math.ceil(origW / aspect));
                targetW = Math.round(targetH * aspect);
                if (targetW < origW) {
                    targetW = origW;
                    targetH = Math.max(origH, Math.ceil(origW / aspect));
                }
                const mult = Math.max(1, Math.min(5, scale));
                targetW = Math.round(targetW * mult);
                targetH = Math.round(targetH * mult);
            }

            const { offsetX, offsetY } = resolveExpandOffset(
                targetW,
                targetH,
                origW,
                origH,
                isOriginalRatio,
                anchor,
                sourceOffsetXRatio,
                sourceOffsetYRatio,
            );

            // 合成图：黑底 + 原图按锚点放置
            const compositeCanvas = document.createElement('canvas');
            compositeCanvas.width = targetW;
            compositeCanvas.height = targetH;
            const compCtx = compositeCanvas.getContext('2d');
            if (!compCtx) {
                reject(new Error('无法创建 Canvas 上下文'));
                return;
            }
            compCtx.fillStyle = '#000000';
            compCtx.fillRect(0, 0, targetW, targetH);
            compCtx.drawImage(img, offsetX, offsetY, origW, origH);

            // 蒙版：白=扩展区（修改），黑=原图（保留）
            const maskCanvas = document.createElement('canvas');
            maskCanvas.width = targetW;
            maskCanvas.height = targetH;
            const maskCtx = maskCanvas.getContext('2d');
            if (!maskCtx) {
                reject(new Error('无法创建蒙版 Canvas 上下文'));
                return;
            }
            maskCtx.fillStyle = '#ffffff';
            maskCtx.fillRect(0, 0, targetW, targetH);
            maskCtx.fillStyle = '#000000';
            maskCtx.fillRect(offsetX, offsetY, origW, origH);

            const maskBase64 = maskCanvas.toDataURL('image/png').split(',')[1];
            compositeCanvas.toBlob(
                (blob) => {
                    if (blob) {
                        resolve({
                            compositeBlob: blob,
                            maskBase64,
                            width: targetW,
                            height: targetH,
                        });
                    } else {
                        reject(new Error('合成图 toBlob 失败'));
                    }
                },
                'image/png'
            );
        };

        img.onerror = () => reject(new Error('图片加载失败'));
        img.src = originalImageUrl;
    });
}
