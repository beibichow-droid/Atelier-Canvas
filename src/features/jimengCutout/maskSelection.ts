export type MaskPoint = { x: number; y: number };
export type MaskStroke = { tool: 'brush' | 'eraser'; size: number; points: MaskPoint[] };
export type MaskOperation = MaskStroke | { tool: 'subject' } | { tool: 'region'; pixels: Uint8ClampedArray; width: number; height: number; erase: boolean };

export function maskPoint(clientX: number, clientY: number, bounds: { left: number; top: number; width: number; height: number }): MaskPoint {
    return { x: Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height)) };
}

/** Quick selection operates on connected foreground from Jimeng, never on invented object labels. */
export function connectedSubject(alpha: Uint8ClampedArray, width: number, height: number, x: number, y: number): Uint8ClampedArray | null {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= width || y >= height || alpha[y * width + x] < 16) return null;
    const selected = new Uint8ClampedArray(width * height);
    const queue = new Int32Array(width * height);
    let head = 0, tail = 0;
    const add = (i: number) => {
        if (!selected[i] && alpha[i] >= 16) { selected[i] = alpha[i]; queue[tail++] = i; }
    };
    add(y * width + x);
    while (head < tail) {
        const i = queue[head++], px = i % width;
        if (px > 0) add(i - 1);
        if (px + 1 < width) add(i + 1);
        if (i >= width) add(i - width);
        if (i + width < selected.length) add(i + width);
    }
    return selected;
}

export function renderMask(ctx: CanvasRenderingContext2D, operations: MaskOperation[], subject?: CanvasImageSource, clipOfficialResult = false) {
    const { width, height } = ctx.canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const op of operations) {
        if (op.tool === 'subject') {
            ctx.clearRect(0, 0, width, height);
            ctx.globalCompositeOperation = 'source-over';
            // The official result already contains feathered alpha; do not multiply it a second time on export.
            if (clipOfficialResult) ctx.fillRect(0, 0, width, height);
            else if (subject) ctx.drawImage(subject, 0, 0, width, height);
        } else if (op.tool === 'region') {
            const region = document.createElement('canvas'); region.width = op.width; region.height = op.height;
            const regionCtx = region.getContext('2d')!;
            const data = regionCtx.createImageData(op.width, op.height);
            for (let i = 0; i < op.pixels.length; i++) { data.data[i * 4] = 255; data.data[i * 4 + 1] = 255; data.data[i * 4 + 2] = 255; data.data[i * 4 + 3] = (clipOfficialResult || op.erase) && op.pixels[i] ? 255 : op.pixels[i]; }
            regionCtx.putImageData(data, 0, 0);
            ctx.globalCompositeOperation = op.erase ? 'destination-out' : 'source-over';
            ctx.drawImage(region, 0, 0, width, height);
            region.width = 0; region.height = 0;
        } else if (op.points.length) {
            ctx.globalCompositeOperation = op.tool === 'eraser' ? 'destination-out' : 'source-over';
            ctx.lineWidth = op.size * width;
            const first = op.points[0];
            ctx.beginPath(); ctx.arc(first.x * width, first.y * height, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.moveTo(first.x * width, first.y * height);
            for (const point of op.points.slice(1)) ctx.lineTo(point.x * width, point.y * height);
            ctx.stroke();
        }
    }
    ctx.globalCompositeOperation = 'source-over';
}
