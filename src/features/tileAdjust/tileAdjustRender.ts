import { tileAssignment, tileMask, tileShapes, tileSourceRect, type TileDraft } from './tileAdjust';
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type TileImage = CanvasImageSource & { width: number; height: number };
export function drawRelationTile(context: Context, draft: TileDraft, terrainId: number, mask: number, image: TileImage | null, x: number, y: number, size: number) {
    const terrain = draft.terrains[terrainId], assignment = tileAssignment(terrain, draft.relation, mask), rect = tileSourceRect(terrain, assignment.cell);
    context.save(); context.beginPath(); context.rect(x, y, size, size); context.clip(); context.translate(x + size / 2, y + size / 2); context.imageSmoothingEnabled = false;
    if (terrain.source) {
        context.rotate(assignment.turns * Math.PI / 2); context.scale(assignment.flipX ? -1 : 1, assignment.flipY ? -1 : 1);
        if (image && rect) { const sx = image.width / terrain.source.width, sy = image.height / terrain.source.height; context.drawImage(image, rect.x * sx, rect.y * sy, rect.width * sx, rect.height * sy, -size / 2, -size / 2, size, size); }
    } else {
        context.translate(-size / 2, -size / 2); context.fillStyle = terrain.color; context.fillRect(0, 0, size, size); context.strokeStyle = '#00000050'; context.lineWidth = size / 32;
        const edges = [[0, 0, size, 0], [size, 0, size, size], [0, size, size, size], [0, 0, 0, size]];
        edges.forEach(([x1, y1, x2, y2], i) => { if (!(mask & 1 << i)) { context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke(); } });
        if (draft.relation === 'blob') for (const [i, [a, b, cx, cy, dx, dy]] of [[1, 2, size, 0, -1, 1], [2, 4, size, size, -1, -1], [4, 8, 0, size, 1, -1], [8, 1, 0, 0, 1, 1]].entries()) {
            if ((mask & a) && (mask & b) && !(mask & 1 << (i + 4))) { const r = size / 4; context.globalCompositeOperation = 'destination-out'; context.beginPath(); context.moveTo(cx, cy); context.lineTo(cx + dx * r, cy); context.lineTo(cx, cy + dy * r); context.closePath(); context.fill(); context.globalCompositeOperation = 'source-over'; }
        }
    }
    context.restore();
}
export function drawTileMap(context: Context, draft: TileDraft, images: (TileImage | null)[], width: number, height: number, grid = false) {
    context.clearRect(0, 0, width, height); const w = width / draft.width, h = height / draft.height;
    context.save(); context.scale(w, h);
    for (let y = 0; y < draft.height; y++) for (let x = 0; x < draft.width; x++) { const terrain = draft.cells[y * draft.width + x]; if (terrain >= 0) drawRelationTile(context, draft, terrain, tileMask(draft, x, y), images[terrain], x, y, 1); }
    context.restore();
    if (grid) { context.strokeStyle = '#80808055'; context.lineWidth = 1; context.beginPath(); for (let x = 0; x <= draft.width; x++) { context.moveTo(x * w, 0); context.lineTo(x * w, height); } for (let y = 0; y <= draft.height; y++) { context.moveTo(0, y * h); context.lineTo(width, y * h); } context.stroke(); }
}
export function drawTileAtlas(context: Context, draft: TileDraft, terrain: number, image: TileImage | null, size: number) {
    const columns = draft.relation === 'blob' ? 8 : 4;
    tileShapes(draft.relation).forEach((mask, i) => drawRelationTile(context, draft, terrain, mask, image, i % columns * size, Math.floor(i / columns) * size, size));
}
