import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import type { Box1000, DetectedSegment, SegmentEditOp } from './smartObjectTypes';

/** 将任意归一化 0..1 矩形转换为 [ymin, xmin, ymax, xmax] (0..1000) */
export function normalizeRectToBox1000(x0: number, y0: number, x1: number, y1: number): Box1000 {
    const xmin = Math.max(0, Math.min(1000, Math.round(Math.min(x0, x1) * 1000)));
    const xmax = Math.max(0, Math.min(1000, Math.round(Math.max(x0, x1) * 1000)));
    const ymin = Math.max(0, Math.min(1000, Math.round(Math.min(y0, y1) * 1000)));
    const ymax = Math.max(0, Math.min(1000, Math.round(Math.max(y0, y1) * 1000)));
    return [ymin, xmin, Math.max(ymin + 12, ymax), Math.max(xmin + 12, xmax)];
}

/** 稳健解析视觉模型返回的 0..1000 边界框 JSON，自动过滤全图背景与过小噪点 */
export function parseDetectedSegmentsJson(rawText: string): DetectedSegment[] {
    const trimmed = String(rawText || '').trim();
    const start = trimmed.indexOf('[');
    const end = trimmed.lastIndexOf(']');
    if (start < 0 || end <= start) return [];

    let parsed: unknown;
    try {
        parsed = JSON.parse(trimmed.slice(start, end + 1));
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];

    const out: DetectedSegment[] = [];
    for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i] as {
            label?: string;
            name?: string;
            box_2d?: number[];
            box?: number[];
            priority?: number;
        };
        const rawBox = Array.isArray(item?.box_2d) ? item.box_2d : Array.isArray(item?.box) ? item.box : null;
        if (!rawBox || rawBox.length < 4) continue;
        const ymin = Math.max(0, Math.min(1000, Math.round(Number(rawBox[0]) || 0)));
        const xmin = Math.max(0, Math.min(1000, Math.round(Number(rawBox[1]) || 0)));
        const ymax = Math.max(0, Math.min(1000, Math.round(Number(rawBox[2]) || 0)));
        const xmax = Math.max(0, Math.min(1000, Math.round(Number(rawBox[3]) || 0)));
        const bw = (xmax - xmin) / 1000;
        const bh = (ymax - ymin) / 1000;
        const area = bw * bh;
        // 过滤过小噪点 (< 1.2%) 与整张背景 (> 95%)
        if (bw < 0.012 || bh < 0.012 || area > 0.95) continue;

        const label = String(item.label || item.name || `对象 ${i + 1}`).trim().slice(0, 32);
        if (/^background$/i.test(label) && area > 0.8) continue;

        out.push({
            id: `seg-${i + 1}-${xmin}-${ymin}`,
            label,
            box: [ymin, xmin, ymax, xmax],
            priority: Number(item.priority) || i + 1,
        });
    }

    // 按面积从大到小排序（渲染时大物体在底层，小前景物体在顶层方便点击拾取）
    out.sort((a, b) => {
        const areaA = (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
        const areaB = (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]);
        return areaB - areaA;
    });

    return out.slice(0, 16);
}

/** 构造所有已入队局部修改（编辑 / 改色 / 移除 / 移动缩放旋转）+ 全局提示词的结构化重绘 Prompt */
export function buildQueuedEditPrompt(ops: SegmentEditOp[], globalPrompt: string): string {
    const lines: string[] = [];
    if (ops.length > 0) {
        lines.push(
            'IMAGE 1 is the clean original image to edit.',
            'IMAGE 2 is a spatial annotation guide showing numbered target bounding boxes (and dashed-to-solid movement arrows if any object is moved/resized/rotated). Follow the spatial guide strictly, and NEVER draw any boxes, numbers, arrows, or labels in the final output.',
            'Preserve the exact art style, lighting, background, camera perspective, and all untouched regions of IMAGE 1 faithfully.',
            '',
            'Apply the following targeted object edits:',
        );
        let extraRefIndex = 3;
        ops.forEach((op, idx) => {
            const num = idx + 1;
            const [y1, x1, y2, x2] = op.segment.box;
            const coord = `[ymin=${y1}, xmin=${x1}, ymax=${y2}, xmax=${x2}] (0..1000)`;
            if (op.kind === 'prompt') {
                const refNote = op.refImageUrl
                    ? ` Use IMAGE ${extraRefIndex++} as the visual reference for this change.`
                    : '';
                lines.push(`${num}. Edit "${op.segment.label}" at box #${num} ${coord}: ${op.prompt.trim()}.${refNote}`);
            } else if (op.kind === 'color') {
                lines.push(`${num}. Recolor "${op.segment.label}" at box #${num} ${coord} to hex color ${op.hex}, preserving its natural shading, texture, highlights, and material.`);
            } else if (op.kind === 'remove') {
                lines.push(`${num}. Completely remove "${op.segment.label}" at box #${num} ${coord} and seamlessly inpaint the background behind it so there is no trace left.`);
            } else if (op.kind === 'move') {
                const [ty1, tx1, ty2, tx2] = op.targetBox;
                const rotNote = Math.abs(op.rotationDeg) >= 2 ? ` rotated by ${Math.round(op.rotationDeg)} degrees` : '';
                lines.push(
                    `${num}. Move/resize "${op.segment.label}" from its original dashed box #${num} ${coord} to the new solid target box [ymin=${ty1}, xmin=${tx1}, ymax=${ty2}, xmax=${tx2}]${rotNote}, seamlessly inpainting the vacated original area and blending natural shadows/occlusions at the new position.`,
                );
            }
        });
    }
    if (globalPrompt.trim()) {
        lines.push('', `Global adjustment: ${globalPrompt.trim()}.`);
    }
    return lines.join('\n').trim();
}

/** 将待提交的局部修改队列绘制成清晰编号的空间标注引导图（IMAGE 2） */
export async function renderAnnotatedGuideDataUrl(
    imageUrl: string,
    ops: SegmentEditOp[],
): Promise<string> {
    const img = await loadHtmlImage(imageUrl);
    const rawW = img.naturalWidth || img.width || 1024;
    const rawH = img.naturalHeight || img.height || 1024;
    const scale = Math.min(1, 1024 / Math.max(rawW, rawH));
    const w = Math.max(64, Math.round(rawW * scale));
    const h = Math.max(64, Math.round(rawH * scale));

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return imageUrl;

    ctx.drawImage(img, 0, 0, w, h);
    const colors = ['#ff2aa4', '#22d3ee', '#facc15', '#4ade80', '#fb923c'];

    ops.forEach((op, idx) => {
        const col = colors[idx % colors.length];
        const [y1, x1, y2, x2] = op.segment.box;
        const rx = (x1 / 1000) * w;
        const ry = (y1 / 1000) * h;
        const rw = ((x2 - x1) / 1000) * w;
        const rh = ((y2 - y1) / 1000) * h;

        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2.5, w * 0.004);
        if (op.kind === 'move') ctx.setLineDash([8, 6]);
        ctx.strokeRect(rx, ry, rw, rh);

        // 编号徽标
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(rx + 14, ry + 14, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#111';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), rx + 14, ry + 14);

        if (op.kind === 'move') {
            const [ty1, tx1, ty2, tx2] = op.targetBox;
            const trx = (tx1 / 1000) * w;
            const try_ = (ty1 / 1000) * h;
            const trw = ((tx2 - tx1) / 1000) * w;
            const trh = ((ty2 - ty1) / 1000) * h;
            ctx.strokeStyle = col;
            ctx.lineWidth = Math.max(3, w * 0.005);
            ctx.strokeRect(trx, try_, trw, trh);
            // 中心连接箭头
            const cx0 = rx + rw / 2;
            const cy0 = ry + rh / 2;
            const cx1 = trx + trw / 2;
            const cy1 = try_ + trh / 2;
            ctx.beginPath();
            ctx.moveTo(cx0, cy0);
            ctx.lineTo(cx1, cy1);
            ctx.stroke();
        }
        ctx.restore();
    });

    return c.toDataURL('image/jpeg', 0.86);
}

/** 按 0..1000 框外扩 12% 裁剪目标区域用于独立「提取透明物体」 */
export async function cropSegmentRegionDataUrl(imageUrl: string, box: Box1000): Promise<string> {
    const img = await loadHtmlImage(imageUrl);
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const [y1, x1, y2, x2] = box;
    const padX = Math.max(40, (x2 - x1) * 0.14);
    const padY = Math.max(40, (y2 - y1) * 0.14);
    const sx = Math.max(0, Math.round(((x1 - padX) / 1000) * iw));
    const sy = Math.max(0, Math.round(((y1 - padY) / 1000) * ih));
    const ex = Math.min(iw, Math.round(((x2 + padX) / 1000) * iw));
    const ey = Math.min(ih, Math.round(((y2 + padY) / 1000) * ih));
    const sw = Math.max(32, ex - sx);
    const sh = Math.max(32, ey - sy);
    const scale = Math.min(1, 1024 / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(32, Math.round(sw * scale));
    c.height = Math.max(32, Math.round(sh * scale));
    c.getContext('2d')?.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
}
