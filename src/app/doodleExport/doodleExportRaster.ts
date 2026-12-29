import { selectionBounds } from '../doodleSelection/doodleSelectionGeometry';
import type { DoodleExportRequest, DoodleExportBindings } from './doodleExportTypes';

/** Freeze selected geometry before encoding or storage can yield. */
export function captureDoodleExport(r: Pick<DoodleExportBindings, 'strokes' | 'selectedIds'>): DoodleExportRequest | null {
    const ids = new Set(r.selectedIds);
    const strokes = r.strokes.filter(stroke => ids.has(stroke.id) && stroke.points.length)
        .map(stroke => ({ ...stroke, points: stroke.points.map(point => ({ ...point })) }));
    const bounds = selectionBounds(strokes);
    if (!bounds) return null;
    const width = Math.max(1, Math.ceil(bounds.maxX - bounds.minX)), height = Math.max(1, Math.ceil(bounds.maxY - bounds.minY));
    if (![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, width, height].every(Number.isFinite)) throw new Error('涂鸦选区坐标无效');
    return { strokes, bounds, width, height };
}

/** Retains the original grey background and polyline/dot rasterization, independent of preview smoothing. */
export async function encodeDoodleExport(request: DoodleExportRequest): Promise<Blob> {
    const canvas = document.createElement('canvas');
    try {
        canvas.width = request.width; canvas.height = request.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建涂鸦导出画布');
        const { minX, minY } = request.bounds;
        ctx.fillStyle = '#F5F5F5'; ctx.fillRect(0, 0, request.width, request.height);
        for (const stroke of request.strokes) {
            ctx.strokeStyle = stroke.color; ctx.lineWidth = stroke.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            const first = stroke.points[0]; if (!first) continue;
            ctx.beginPath();
            if (stroke.points.length === 1) {
                ctx.arc(first.x - minX, first.y - minY, Math.max(stroke.width / 2, .5), 0, Math.PI * 2);
                ctx.fillStyle = stroke.color; ctx.fill(); continue;
            }
            ctx.moveTo(first.x - minX, first.y - minY);
            for (let i = 1; i < stroke.points.length; i++) ctx.lineTo(stroke.points[i].x - minX, stroke.points[i].y - minY);
            ctx.stroke();
        }
        return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('导出涂鸦画板失败')), 'image/png'));
    } finally {
        canvas.width = 0; canvas.height = 0;
    }
}
