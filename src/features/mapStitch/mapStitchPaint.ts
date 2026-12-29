import type { MapMark } from './mapStitch';
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function paintMapCollision(ctx: Context, marks: readonly MapMark[]) {
    ctx.fillStyle = ctx.strokeStyle = '#fff'; ctx.lineCap = ctx.lineJoin = 'round';
    for (const mark of marks) {
        ctx.globalCompositeOperation = mark.erase ? 'destination-out' : 'source-over';
        if (mark.kind === 'rect') ctx.fillRect(mark.x, mark.y, mark.width, mark.height);
        else if (mark.points.length) {
            ctx.beginPath(); ctx.lineWidth = mark.size; ctx.moveTo(mark.points[0].x, mark.points[0].y);
            for (const point of mark.points.slice(1)) ctx.lineTo(point.x, point.y);
            if (mark.points.length === 1) { ctx.arc(mark.points[0].x, mark.points[0].y, mark.size / 2, 0, Math.PI * 2); ctx.fill(); } else ctx.stroke();
        }
    }
    ctx.globalCompositeOperation = 'source-over';
}
export function packMapCollision(data: Uint8ClampedArray) {
    const bits = new Uint8Array(Math.ceil(data.length / 4 / 8));
    for (let i = 0; i < data.length / 4; i++) if (data[i * 4 + 3] >= 128) bits[i >> 3] |= 1 << (i & 7);
    return bits;
}
