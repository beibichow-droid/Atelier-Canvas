/**
 * 图片输入节点「移动对象」——写入节点 settings.moveObjectData（JSON 字符串）
 * 绘画节点在 useGeneration 中读取并拼入提示词（首版不含 mask 上传）
 */

export type MoveObjectShape = 'rect' | 'lasso';

export interface MoveObjectPoint01 {
    /** 0-1，相对于整张原图宽高 */
    x: number;
    y: number;
}

export interface MoveObjectRectPx {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface MoveObjectRect01 {
    /** 0-1，相对于原图宽高 */
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface MoveObjectDataV1 {
    version: 1;
    status: 'draft' | 'confirmed';
    imageSize: { w: number; h: number };
    subject: { label: string; confidence?: number };
    source: {
        shape: MoveObjectShape;
        rect: MoveObjectRectPx;
        rect01?: MoveObjectRect01;
        /** 套索路径点，使用整图 0-1 坐标；闭合由渲染/蒙版侧完成 */
        lassoPoints01?: MoveObjectPoint01[];
        /** 可选：套索/精细化后的 PNG mask base64（无 data: 前缀） */
        maskPngBase64?: string;
    };
    target: { rect: MoveObjectRectPx; rect01?: MoveObjectRect01 };
    blend?: { featherPx?: number; keepLighting?: boolean };
    prompts: {
        instruction: string;
        backgroundFixHint?: string;
    };
}

export function clampRectToImage(r: MoveObjectRectPx, W: number, H: number): MoveObjectRectPx {
    const x = Math.max(0, Math.min(W - 1, r.x));
    const y = Math.max(0, Math.min(H - 1, r.y));
    const w = Math.max(1, Math.min(W - x, r.w));
    const h = Math.max(1, Math.min(H - y, r.h));
    return { x, y, w, h };
}

export function rectPxTo01(r: MoveObjectRectPx, W: number, H: number): MoveObjectRect01 {
    const w = Math.max(1, W);
    const h = Math.max(1, H);
    return {
        x: Math.max(0, Math.min(1, r.x / w)),
        y: Math.max(0, Math.min(1, r.y / h)),
        w: Math.max(0, Math.min(1, r.w / w)),
        h: Math.max(0, Math.min(1, r.h / h)),
    };
}

/** 文字编辑同款思路：0-1 相对原图 → 像素框，再夹到图像内（与 API / 蒙版坐标系一致） */
export function rect01ToPx(r: MoveObjectRect01, W: number, H: number): MoveObjectRectPx {
    const iw = Math.max(1, Math.round(W));
    const ih = Math.max(1, Math.round(H));
    // 先算浮点角点再取整，避免 x/w、y/h 各自 round 导致框大小/shift 多 1px
    const x0 = r.x * iw;
    const y0 = r.y * ih;
    const x1 = (r.x + r.w) * iw;
    const y1 = (r.y + r.h) * ih;
    const x = Math.round(x0);
    const y = Math.round(y0);
    const w = Math.max(1, Math.round(x1) - x);
    const h = Math.max(1, Math.round(y1) - y);
    return clampRectToImage({ x, y, w, h }, iw, ih);
}

export function isValidMoveObjectRect01(r: MoveObjectRect01): boolean {
    const { x, y, w, h } = r;
    if (![x, y, w, h].every((n) => Number.isFinite(n))) return false;
    if (w <= 0 || h <= 0) return false;
    if (x < -0.001 || y < -0.001 || x + w > 1.001 || y + h > 1.001) return false;
    return true;
}

export function isValidMoveObjectPoint01(point: MoveObjectPoint01): boolean {
    return (
        Number.isFinite(point.x) &&
        Number.isFinite(point.y) &&
        point.x >= -0.001 &&
        point.y >= -0.001 &&
        point.x <= 1.001 &&
        point.y <= 1.001
    );
}

/** 套索点集的像素包围框；落盘/目标变换只以这一份几何结果为准。 */
export function lassoPoints01ToRectPx(
    points: MoveObjectPoint01[],
    W: number,
    H: number
): MoveObjectRectPx | null {
    const valid = points.filter(isValidMoveObjectPoint01);
    if (valid.length < 3) return null;
    const iw = Math.max(1, Math.round(W));
    const ih = Math.max(1, Math.round(H));
    const xs = valid.map((point) => point.x * iw);
    const ys = valid.map((point) => point.y * ih);
    const x0 = Math.floor(Math.min(...xs));
    const y0 = Math.floor(Math.min(...ys));
    const x1 = Math.ceil(Math.max(...xs));
    const y1 = Math.ceil(Math.max(...ys));
    return clampRectToImage(
        { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) },
        iw,
        ih
    );
}

function pointSegmentDistance01(
    point: MoveObjectPoint01,
    start: MoveObjectPoint01,
    end: MoveObjectPoint01
): number {
    const vx = end.x - start.x;
    const vy = end.y - start.y;
    const len2 = vx * vx + vy * vy;
    if (len2 <= Number.EPSILON) return Math.hypot(point.x - start.x, point.y - start.y);
    const t = Math.max(0, Math.min(1, ((point.x - start.x) * vx + (point.y - start.y) * vy) / len2));
    return Math.hypot(point.x - (start.x + t * vx), point.y - (start.y + t * vy));
}

/** RDP 简化套索，减少 JSON/渲染负担，同时保留几何轮廓。 */
export function simplifyLassoPoints01(
    points: MoveObjectPoint01[],
    tolerance01: number,
    maxPoints = 320
): MoveObjectPoint01[] {
    const clean = points
        .filter(isValidMoveObjectPoint01)
        .map((point) => ({ x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) }));
    if (clean.length <= 3) return clean;

    const rdp = (input: MoveObjectPoint01[]): MoveObjectPoint01[] => {
        if (input.length <= 2) return input;
        let index = -1;
        let maxDistance = 0;
        for (let i = 1; i < input.length - 1; i += 1) {
            const distance = pointSegmentDistance01(input[i], input[0], input[input.length - 1]);
            if (distance > maxDistance) {
                index = i;
                maxDistance = distance;
            }
        }
        if (index < 0 || maxDistance <= tolerance01) return [input[0], input[input.length - 1]];
        const left = rdp(input.slice(0, index + 1));
        const right = rdp(input.slice(index));
        return [...left.slice(0, -1), ...right];
    };

    let simplified = rdp(clean);
    if (simplified.length > maxPoints) {
        const step = (simplified.length - 1) / Math.max(1, maxPoints - 1);
        simplified = Array.from({ length: maxPoints }, (_, index) => simplified[Math.round(index * step)]);
    }
    return simplified;
}

function rectAreaPx(r: MoveObjectRectPx): number {
    return Math.max(0, r.w) * Math.max(0, r.h);
}

function rectIntersectPx(a: MoveObjectRectPx, b: MoveObjectRectPx): { x: number; y: number; w: number; h: number } {
    const x0 = Math.max(a.x, b.x);
    const y0 = Math.max(a.y, b.y);
    const x1 = Math.min(a.x + a.w, b.x + b.w);
    const y1 = Math.min(a.y + a.h, b.y + b.h);
    const w = Math.max(0, x1 - x0);
    const h = Math.max(0, y1 - y0);
    return { x: x0, y: y0, w, h };
}

function rectIouPx(a: MoveObjectRectPx, b: MoveObjectRectPx): number {
    const inter = rectAreaPx(rectIntersectPx(a, b));
    const union = rectAreaPx(a) + rectAreaPx(b) - inter;
    if (union <= 0) return 0;
    return inter / union;
}

/**
 * 判断“移动对象”是否更接近「原地编辑/同区域调整」而非「搬运到远处」。
 * - 供生成侧提示词选择更严格的编辑要求
 */
export function isMoveObjectInPlaceLike(
    srcPx: MoveObjectRectPx,
    tgtPx: MoveObjectRectPx,
    imageW: number,
    imageH: number
): boolean {
    const W = Math.max(1, Math.round(imageW));
    const H = Math.max(1, Math.round(imageH));

    const src = clampRectToImage(srcPx, W, H);
    const tgt = clampRectToImage(tgtPx, W, H);

    const scale = computeMoveObjectUniformScale(src, tgt);
    // 明显缩放时不要走「原地轻微重绘」：否则模型常保持原尺寸
    if (isMoveObjectScaleChange(scale)) return false;

    // 1) 高重叠：IoU 足够大 → 基本就是同区域改稿
    const iou = rectIouPx(src, tgt);
    if (iou >= 0.35) return true;

    // 2) 中心接近：中心距离占图像对角线比例很小 → 视为原地编辑
    const scx = src.x + src.w / 2;
    const scy = src.y + src.h / 2;
    const tcx = tgt.x + tgt.w / 2;
    const tcy = tgt.y + tgt.h / 2;
    const dx = scx - tcx;
    const dy = scy - tcy;
    const dist = Math.hypot(dx, dy);
    const diag = Math.hypot(W, H);
    if (diag > 0 && dist / diag <= 0.08) return true;

    // 3) 小位移 + 大小变化：中心略有偏移但两框明显相邻/重叠边缘
    //    用“交集面积占较小框面积”的比例兜底，避免 IoU 被大小差异稀释
    const inter = rectAreaPx(rectIntersectPx(src, tgt));
    const minArea = Math.max(1, Math.min(rectAreaPx(src), rectAreaPx(tgt)));
    if (inter / minArea >= 0.55) return true;

    return false;
}

/** 外扩像素框并夹到图像内，供源区清残影 / 目标区融合留边。 */
export function inflateMoveObjectRectPx(
    r: MoveObjectRectPx,
    padPx: number,
    imageW: number,
    imageH: number
): MoveObjectRectPx {
    const pad = Math.max(0, Math.round(padPx));
    return clampRectToImage(
        { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 },
        imageW,
        imageH
    );
}

/**
 * 把源框按原比例居中落入目标框（contain），避免把主体拉伸变形。
 * 目标框只表示放置区域与最大尺度，不是强制拉伸的外接矩形。
 */
export function computeContainedDestRectPx(
    source: MoveObjectRectPx,
    target: MoveObjectRectPx
): MoveObjectRectPx {
    const srcW = Math.max(1, source.w);
    const srcH = Math.max(1, source.h);
    const scale = Math.min(target.w / srcW, target.h / srcH);
    if (!Number.isFinite(scale) || scale <= 0) return { ...target };
    const w = Math.max(1, srcW * scale);
    const h = Math.max(1, srcH * scale);
    return {
        x: target.x + (target.w - w) / 2,
        y: target.y + (target.h - h) / 2,
        w,
        h,
    };
}

export function computeContainedTargetRect01(
    source: MoveObjectRect01,
    target: MoveObjectRect01
): MoveObjectRect01 {
    const srcW = Math.max(1e-8, source.w);
    const srcH = Math.max(1e-8, source.h);
    const scale = Math.min(target.w / srcW, target.h / srcH);
    if (!Number.isFinite(scale) || scale <= 0) return { ...target };
    const w = srcW * scale;
    const h = srcH * scale;
    return {
        x: target.x + (target.w - w) / 2,
        y: target.y + (target.h - h) / 2,
        w,
        h,
    };
}

/** 定位图贴主体时的羽化半径：放大时加大，避免源框旧背景被一起放大成矩形切割。 */
export function computeMoveObjectPasteFeatherPx(destW: number, destH: number, scale = 1): number {
    const minSide = Math.max(1, Math.min(destW, destH));
    if (Number.isFinite(scale) && scale < 0.92) {
        return Math.max(6, Math.min(28, Math.round(minSide * 0.04)));
    }
    const ratio = Number.isFinite(scale) && scale > 1.08 ? 0.1 : 0.058;
    return Math.max(12, Math.min(80, Math.round(minSide * ratio)));
}

/** 源框 → 目标框的均匀缩放（contain：取宽高比中更紧的一边）。 */
export function computeMoveObjectUniformScale(
    source: MoveObjectRectPx,
    target: MoveObjectRectPx
): number {
    const scale = Math.min(target.w / Math.max(1, source.w), target.h / Math.max(1, source.h));
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

export function isMoveObjectScaleChange(scale: number, threshold = 0.12): boolean {
    return Number.isFinite(scale) && Math.abs(scale - 1) >= threshold;
}

/** 尺度约束单独成行，原地/搬运都要带上，避免模型只挪位置不改大小。 */
export function buildMoveObjectScaleConstraintLine(options: {
    label: string;
    scale: number;
    containedPx: MoveObjectRectPx;
}): string {
    const { label, scale, containedPx } = options;
    const pct = Math.max(1, Math.round(scale * 100));
    const fitW = Math.max(1, Math.round(containedPx.w));
    const fitH = Math.max(1, Math.round(containedPx.h));
    if (!isMoveObjectScaleChange(scale)) {
        return `尺度：目标框与源框接近，保持「${label}」原有大小，最终外接约 ${fitW}×${fitH}px。`;
    }
    const verb = scale < 1 ? '缩小' : '放大';
    return (
        `【尺度必须改变】必须把「${label}」按目标框均匀${verb}到原尺寸的 ${pct}%（${scale.toFixed(2)}×），` +
        `最终外接约 ${fitW}×${fitH}px，在目标框内居中。` +
        `禁止保持原图中的原尺寸，禁止只改位置不改大小；定位预览里的主体大小就是最终必须采用的大小。`
    );
}

/** 搬运（非原地）时追加的几何 / 场景约束，供生成侧提示词使用。 */
export function buildMoveObjectRelocationConstraintLines(options: {
    label: string;
    sourcePx: MoveObjectRectPx;
    targetPx: MoveObjectRectPx;
    containedPx: MoveObjectRectPx;
    imageW: number;
    imageH: number;
}): string[] {
    const { label, sourcePx, targetPx, containedPx, imageW, imageH } = options;
    const W = Math.max(1, imageW);
    const H = Math.max(1, imageH);
    const fmt01 = (n: number) => (Number.isFinite(n) ? n.toFixed(4) : String(n));
    const scx = (sourcePx.x + sourcePx.w / 2) / W;
    const scy = (sourcePx.y + sourcePx.h / 2) / H;
    const boxCx = (targetPx.x + targetPx.w / 2) / W;
    const boxCy = (targetPx.y + targetPx.h / 2) / H;
    const tcx = (containedPx.x + containedPx.w / 2) / W;
    const tcy = (containedPx.y + containedPx.h / 2) / H;
    const scale = computeMoveObjectUniformScale(sourcePx, targetPx);
    const dxPx = Math.round(containedPx.x + containedPx.w / 2 - (sourcePx.x + sourcePx.w / 2));
    const dyPx = Math.round(containedPx.y + containedPx.h / 2 - (sourcePx.y + sourcePx.h / 2));
    const fitW = Math.max(1, Math.round(containedPx.w));
    const fitH = Math.max(1, Math.round(containedPx.h));

    return [
        `几何锚定（相对整图 0-1，原点左上）：源框中心≈(${fmt01(scx)},${fmt01(scy)})，目标框中心≈(${fmt01(boxCx)},${fmt01(boxCy)})，主体最终视觉中心≈(${fmt01(tcx)},${fmt01(tcy)})。` +
            `必须把「${label}」完整移入目标框，且按原比例缩放后居中落入目标框（最终外接框约 x=${Math.round(containedPx.x)}, y=${Math.round(containedPx.y)}, w=${fitW}, h=${fitH}）；禁止把主体放在源区或其它位置；源区只补背景、不得残留同一主体。`,
        `尺度与位移：均匀缩放约 ${scale.toFixed(2)}×，视觉中心平移约 (${dxPx}px, ${dyPx}px)。主体须占据上述最终外接框，大小必须跟随目标框，禁止保持原尺寸、禁止缩到目标框角落、禁止只移到「附近空白处」。`,
        `场景约束：若目标框与画面已有物体重叠，必须把「${label}」安放到该已有物体之上并保持接触与遮挡关系；禁止把已有物体改画成墙、窗、台面、地平线等新结构，禁止发明原图中不存在的建筑或遮挡。`,
        `保真：除源区（清除主体并按周围纹理补背景）与目标区（放入主体并融合边缘）外，其余区域必须保持原图构图、角色、道具与透视，不得重绘整张图。`,
        `融合：只把「${label}」本身放到新位置，禁止把源框里的旧背景一起放大/平移成矩形色块；主体轮廓必须与新背景无缝衔接，禁止竖直接缝、硬边切割、能看出「贴了一块」的矩形边界。`,
        `成图必须是干净成品，禁止出现任何色框、黄框、橙框、蓝框、虚线框、标注文字、斜线遮罩或界面叠加；文中的「源框/目标框」只是坐标描述，不是要画到照片上的线。`,
    ];
}

export function defaultMoveObjectRects(W: number, H: number): { source: MoveObjectRectPx; target: MoveObjectRectPx } {
    const sw = Math.round(W * 0.38);
    const sh = Math.round(H * 0.42);
    const sx = Math.round((W - sw) / 2);
    const sy = Math.round(H * 0.28);
    const tw = Math.round(W * 0.28);
    const th = Math.round(H * 0.32);
    const tx = Math.round((W - tw) / 2);
    const ty = Math.round((H - th) / 2);
    return {
        source: clampRectToImage({ x: sx, y: sy, w: sw, h: sh }, W, H),
        target: clampRectToImage({ x: tx, y: ty, w: tw, h: th }, W, H),
    };
}

function pickRect(raw: unknown): MoveObjectRectPx | null {
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    const x = Number(o.x);
    const y = Number(o.y);
    const w = Number(o.w ?? o.width);
    const h = Number(o.h ?? o.height);
    if ([x, y, w, h].some((n) => !Number.isFinite(n))) return null;
    return { x, y, w, h };
}

/** 从 LLM 返回文本中提取 JSON 并规范为 MoveObjectDataV1 */
export function parseMoveObjectDataFromLlm(
    content: string,
    imageW: number,
    imageH: number,
    fallback: { source: MoveObjectRectPx; target: MoveObjectRectPx; userHint: string }
): MoveObjectDataV1 {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
        throw new Error('模型未返回 JSON');
    }
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

    const src01Raw = (parsed.source as any)?.rect01;
    const tgt01Raw = (parsed.target as any)?.rect01;
    const src01 =
        src01Raw && typeof src01Raw === 'object'
            ? {
                  x: Number((src01Raw as any).x),
                  y: Number((src01Raw as any).y),
                  w: Number((src01Raw as any).w),
                  h: Number((src01Raw as any).h),
              }
            : null;
    const tgt01 =
        tgt01Raw && typeof tgt01Raw === 'object'
            ? {
                  x: Number((tgt01Raw as any).x),
                  y: Number((tgt01Raw as any).y),
                  w: Number((tgt01Raw as any).w),
                  h: Number((tgt01Raw as any).h),
              }
            : null;

    const srcRectPx = pickRect(parsed.source && (parsed.source as any).rect) ?? fallback.source;
    const tgtRectPx = pickRect(parsed.target && (parsed.target as any).rect) ?? fallback.target;
    const srcRect =
        src01 && isValidMoveObjectRect01(src01) ? rect01ToPx(src01, imageW, imageH) : srcRectPx;
    const tgtRect =
        tgt01 && isValidMoveObjectRect01(tgt01) ? rect01ToPx(tgt01, imageW, imageH) : tgtRectPx;

    const subject = (parsed.subject as Record<string, unknown>) || {};
    const label = typeof subject.label === 'string' && subject.label.trim() ? subject.label.trim() : '主体';
    const confidence =
        typeof subject.confidence === 'number' && Number.isFinite(subject.confidence)
            ? Math.max(0, Math.min(1, subject.confidence))
            : undefined;

    const prompts = (parsed.prompts as Record<string, unknown>) || {};
    let instruction =
        typeof prompts.instruction === 'string' && prompts.instruction.trim()
            ? prompts.instruction.trim()
            : buildDefaultPrompts(fallback.userHint).instruction;
    const backgroundFixHint =
        typeof prompts.backgroundFixHint === 'string' && prompts.backgroundFixHint.trim()
            ? prompts.backgroundFixHint.trim()
            : buildDefaultPrompts(fallback.userHint).backgroundFixHint;

    // 与「写入」本地保存一致：用户写了补充说明则必须进落盘 instruction，生成侧才能读到；模型若已写完整条可不再重复追加
    const supplement = (fallback.userHint || '').trim();
    if (supplement && !instruction.includes(supplement)) {
        instruction = `${instruction} 用户补充：${supplement}`.trim();
    }

    const shape: MoveObjectShape =
        (parsed.source as any)?.shape === 'lasso' ? 'lasso' : 'rect';

    const blend = (parsed.blend as Record<string, unknown>) || {};
    const featherPx =
        typeof blend.featherPx === 'number' && Number.isFinite(blend.featherPx)
            ? Math.max(0, Math.round(blend.featherPx))
            : 16;
    const keepLighting = blend.keepLighting !== false;

    return {
        version: 1,
        status: 'confirmed',
        imageSize: { w: imageW, h: imageH },
        subject: { label, confidence },
        source: {
            shape,
            rect: clampRectToImage(srcRect, imageW, imageH),
            rect01: rectPxTo01(clampRectToImage(srcRect, imageW, imageH), imageW, imageH),
        },
        target: {
            rect: clampRectToImage(tgtRect, imageW, imageH),
            rect01: rectPxTo01(clampRectToImage(tgtRect, imageW, imageH), imageW, imageH),
        },
        blend: { featherPx, keepLighting },
        prompts: { instruction, backgroundFixHint },
    };
}

export function buildDefaultPrompts(userHint: string): { instruction: string; backgroundFixHint: string } {
    const hint = (userHint || '').trim();
    return {
        instruction: [
            '在保持整张图风格、光照与构图一致的前提下，将源矩形内的主体移动到目标矩形位置，并按目标框相对源框的尺寸比例缩放（目标框更小则缩小，更大则放大），居中放入目标框。',
            '原主体区域需自然补全背景，与周围融合；新位置主体须安放在目标处已有物体之上，禁止发明墙、窗、台面等新结构。成图不要出现色框、虚线框、矩形切割块或标注文字。',
            hint ? `用户补充：${hint}` : '',
        ]
            .filter(Boolean)
            .join(' '),
        backgroundFixHint: '原位置按周围纹理与透视修补，避免出现明显接缝或复制粘贴感。',
    };
}

export function buildMoveObjectDataWithoutLlm(
    imageW: number,
    imageH: number,
    source: MoveObjectRectPx,
    target: MoveObjectRectPx,
    userHint: string,
    labelFallback = '主体',
    selection?: {
        shape?: MoveObjectShape;
        lassoPoints01?: MoveObjectPoint01[];
        maskPngBase64?: string;
    }
): MoveObjectDataV1 {
    const p = buildDefaultPrompts(userHint);
    return {
        version: 1,
        status: 'confirmed',
        imageSize: { w: imageW, h: imageH },
        subject: { label: labelFallback, confidence: 1 },
        source: {
            shape: selection?.shape === 'lasso' ? 'lasso' : 'rect',
            rect: clampRectToImage(source, imageW, imageH),
            rect01: rectPxTo01(clampRectToImage(source, imageW, imageH), imageW, imageH),
            ...(selection?.shape === 'lasso' && selection.lassoPoints01
                ? { lassoPoints01: selection.lassoPoints01.filter(isValidMoveObjectPoint01) }
                : {}),
            ...(selection?.maskPngBase64 ? { maskPngBase64: selection.maskPngBase64 } : {}),
        },
        target: {
            rect: clampRectToImage(target, imageW, imageH),
            rect01: rectPxTo01(clampRectToImage(target, imageW, imageH), imageW, imageH),
        },
        blend: { featherPx: 16, keepLighting: true },
        prompts: p,
    };
}
