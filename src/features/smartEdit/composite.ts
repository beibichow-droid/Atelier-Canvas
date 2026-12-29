import type { SmartEditElement, SmartEditPoint, SmartEditTextEl } from './types';

const textFont = (fontSize: number) => `600 ${Math.max(8, fontSize)}px Inter, "PingFang SC", "Microsoft YaHei", sans-serif`;

export function measureSmartEditText(ctx: CanvasRenderingContext2D, element: SmartEditTextEl) {
    ctx.save();
    ctx.font = textFont(element.fontSize);
    const lines = element.text.split('\n');
    const width = Math.max(...lines.map((line) => ctx.measureText(line).width));
    ctx.restore();
    return { width, height: lines.length * element.fontSize * 1.25 };
}

export function hitTestSmartEditText(ctx: CanvasRenderingContext2D, elements: SmartEditElement[], point: SmartEditPoint) {
    for (let index = elements.length - 1; index >= 0; index -= 1) {
        const element = elements[index];
        if (element.type !== 'text') continue;
        const size = measureSmartEditText(ctx, element);
        if (point.x >= element.x && point.x <= element.x + size.width &&
            point.y >= element.y && point.y <= element.y + size.height) return element;
    }
    return null;
}

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        if (/^https?:/i.test(url)) image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('无法加载原图'));
        image.src = url;
    });
}

function drawArrow(
    ctx: CanvasRenderingContext2D,
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    width: number,
): void {
    const angle = Math.atan2(endY - startY, endX - startX);
    const head = Math.max(10, width * 3.2);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - head * Math.cos(angle - Math.PI / 7), endY - head * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(endX - head * Math.cos(angle + Math.PI / 7), endY - head * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
}

function drawSmoothStroke(
    ctx: CanvasRenderingContext2D,
    points: Array<{ x: number; y: number }>,
): void {
    if (points.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 1) {
        ctx.lineTo(points[0].x + 0.01, points[0].y + 0.01);
        ctx.stroke();
        return;
    }
    for (let i = 1; i < points.length - 1; i += 1) {
        const current = points[i];
        const next = points[i + 1];
        ctx.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
}

/** 合成图烧录画笔/箭头/文字/圆，排除标记针。 */
export function renderSmartEditContent(
    ctx: CanvasRenderingContext2D,
    elements: SmartEditElement[],
): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const element of elements) {
        if (element.type === 'marker') continue;
        if (element.type === 'brush') {
            ctx.strokeStyle = element.color;
            ctx.lineWidth = Math.max(0.5, element.width);
            drawSmoothStroke(ctx, element.points);
            continue;
        }
        if (element.type === 'arrow') {
            ctx.strokeStyle = element.color;
            ctx.fillStyle = element.color;
            ctx.lineWidth = Math.max(0.5, element.width);
            drawArrow(ctx, element.start.x, element.start.y, element.end.x, element.end.y, element.width);
            continue;
        }
        if (element.type === 'circle') {
            ctx.strokeStyle = element.color;
            ctx.lineWidth = Math.max(0.5, element.width);
            ctx.beginPath();
            ctx.ellipse(
                element.x + element.w / 2,
                element.y + element.h / 2,
                Math.abs(element.w) / 2,
                Math.abs(element.h) / 2,
                0,
                0,
                Math.PI * 2,
            );
            ctx.stroke();
            continue;
        }
        ctx.fillStyle = element.color;
        ctx.font = textFont(element.fontSize);
        ctx.textBaseline = 'top';
        element.text.split('\n').forEach((line, index) => {
            ctx.fillText(line, element.x, element.y + index * element.fontSize * 1.25);
        });
    }
    ctx.restore();
}

export async function compositeSmartEditImage(params: {
    imageUrl: string;
    elements: SmartEditElement[];
    sourceWidth: number;
    sourceHeight: number;
}): Promise<Blob> {
    const image = await loadImage(params.imageUrl);
    const width = Math.max(1, image.naturalWidth || params.sourceWidth);
    const height = Math.max(1, image.naturalHeight || params.sourceHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建合成画布');
    ctx.drawImage(image, 0, 0, width, height);
    const scaleX = width / Math.max(1, params.sourceWidth);
    const scaleY = height / Math.max(1, params.sourceHeight);
    ctx.save();
    ctx.scale(scaleX, scaleY);
    renderSmartEditContent(ctx, params.elements);
    ctx.restore();
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('合成图导出失败'))),
            'image/png',
        );
    });
}
