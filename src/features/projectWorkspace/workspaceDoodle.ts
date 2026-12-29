/** 涂鸦编辑的标注元素。坐标和线宽都是原图像素，缩放查看时不会变形。 */
export type DoodleTool = 'pan' | 'brush' | 'arrow' | 'circle' | 'rect' | 'text';
export type DoodlePoint = { x: number; y: number };
type Style = { id: string; color: string; width: number; opacity: number };
export type DoodleElement =
    | (Style & { type: 'brush'; points: DoodlePoint[] })
    | (Style & { type: 'arrow'; start: DoodlePoint; end: DoodlePoint })
    | (Style & { type: 'circle' | 'rect'; start: DoodlePoint; end: DoodlePoint })
    | (Style & { type: 'text'; at: DoodlePoint; text: string });

export const DOODLE_COLORS = ['#ffffff', '#ffc944', '#66d675', '#e5484d'] as const;
/** 三档粗细，按原图长边换算，2K 图和 512 图看上去一样粗。 */
export const DOODLE_SIZES = [1, 2, 4] as const;

export function doodleStrokeWidth(size: number, imageWidth: number, imageHeight: number): number {
    return Math.max(2, (Math.max(imageWidth, imageHeight) / 700) * size * 2);
}

function arrowHead(ctx: CanvasRenderingContext2D, start: DoodlePoint, end: DoodlePoint, width: number) {
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const head = Math.max(10, width * 4);
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 7), end.y - head * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 7), end.y - head * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
}

/** 在原图坐标系里画全部标注；预览画布和导出合成图共用。 */
export function renderDoodle(ctx: CanvasRenderingContext2D, elements: readonly DoodleElement[]): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const element of elements) {
        ctx.globalAlpha = element.opacity;
        ctx.strokeStyle = element.color;
        ctx.fillStyle = element.color;
        ctx.lineWidth = element.width;
        if (element.type === 'brush') {
            const [first, ...rest] = element.points;
            if (!first) continue;
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            if (!rest.length) ctx.lineTo(first.x + 0.1, first.y);
            for (const point of rest) ctx.lineTo(point.x, point.y);
            ctx.stroke();
        } else if (element.type === 'arrow') {
            ctx.beginPath();
            ctx.moveTo(element.start.x, element.start.y);
            ctx.lineTo(element.end.x, element.end.y);
            ctx.stroke();
            arrowHead(ctx, element.start, element.end, element.width);
        } else if (element.type === 'circle' || element.type === 'rect') {
            const x = Math.min(element.start.x, element.end.x), y = Math.min(element.start.y, element.end.y);
            const w = Math.abs(element.end.x - element.start.x), h = Math.abs(element.end.y - element.start.y);
            ctx.beginPath();
            if (element.type === 'circle') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
            else ctx.roundRect(x, y, w, h, Math.min(12, w / 4, h / 4));
            ctx.stroke();
        } else if (element.type === 'text') {
            const size = element.width * 6;
            ctx.font = `600 ${size}px Inter, "PingFang SC", "Microsoft YaHei", sans-serif`;
            ctx.textBaseline = 'top';
            // 深色描边让白字、黄字在亮背景上也能看清。
            ctx.lineWidth = Math.max(2, size / 8);
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
            element.text.split('\n').forEach((line, index) => {
                ctx.strokeText(line, element.at.x, element.at.y + index * size * 1.25);
                ctx.fillText(line, element.at.x, element.at.y + index * size * 1.25);
            });
        }
    }
    ctx.restore();
}

/** 原图 + 标注合成一张 PNG，尺寸与原图一致。 */
export async function compositeDoodle(image: HTMLImageElement, elements: readonly DoodleElement[]): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建合成画布');
    ctx.drawImage(image, 0, 0);
    renderDoodle(ctx, elements);
    return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('合成图导出失败'))), 'image/png'));
}

/** 只是点了一下、没拖出形状的元素不保留。 */
export function isMeaningfulDoodle(element: DoodleElement): boolean {
    if (element.type === 'brush') return element.points.length > 0;
    if (element.type === 'text') return !!element.text.trim();
    return Math.hypot(element.end.x - element.start.x, element.end.y - element.start.y) > element.width * 1.5;
}

/** 涂鸦改图的对话指令：原图在前、标注图在后，标注只说明位置，成图不能带标注。 */
export function doodleInstruction(originalRel: string, annotatedRel: string, request: string): string {
    return `请基于工作区原图 ${originalRel} 改图。我在 ${annotatedRel} 上用画笔、箭头、圈框和文字标出了要修改的位置（标注只用来说明位置，成图里不要出现任何标注）。生图时把这两张都作为参考图（reference_paths，原图在前），保留原图其余部分的主体、构图和画风不变，只按标注修改，只生成 1 张。\n\n修改要求：${request.trim() || '按标注处的文字说明修改'}`;
}
