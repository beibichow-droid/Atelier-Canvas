import { parseProcessDraft } from '../gameImageProcess/gameImageProcess';
import type { MatteMedia } from '../imageMatte/imageMatte';

export type TileRelation = 'blob' | 'wang';
export type TileTransform = { cell: number; turns: number; flipX: boolean; flipY: boolean };
export type TileTerrain = { name: string; color: string; source?: MatteMedia; cellSize: number; margin: number; gap: number; mapping: Record<TileRelation, Record<string, TileTransform>> };
export type TileDraft = { title: string; relation: TileRelation; width: number; height: number; tileSize: number; wrap: boolean; cells: number[]; terrains: TileTerrain[]; resultId: string };
export type TileRecipe = { draft: TileDraft };
export type TilePoint = { x: number; y: number };
// Cardinal bits first, then diagonals. Export this order explicitly instead of assuming an engine's atlas convention.
export const TILE_NEIGHBORS = [{ name: 'N', x: 0, y: -1 }, { name: 'E', x: 1, y: 0 }, { name: 'S', x: 0, y: 1 }, { name: 'W', x: -1, y: 0 }, { name: 'NE', x: 1, y: -1 }, { name: 'SE', x: 1, y: 1 }, { name: 'SW', x: -1, y: 1 }, { name: 'NW', x: -1, y: -1 }] as const;
export function normalizeTileMask(value: number, relation: TileRelation) {
    const mask = value & 255, edges = mask & 15; if (relation === 'wang') return edges;
    return edges | ((edges & 3) === 3 ? mask & 16 : 0) | ((edges & 6) === 6 ? mask & 32 : 0) | ((edges & 12) === 12 ? mask & 64 : 0) | ((edges & 9) === 9 ? mask & 128 : 0);
}
const BLOB_MASKS = Array.from({ length: 256 }, (_, mask) => mask).filter(mask => normalizeTileMask(mask, 'blob') === mask), WANG_MASKS = Array.from({ length: 16 }, (_, mask) => mask);
export const tileShapes = (relation: TileRelation): readonly number[] => relation === 'blob' ? BLOB_MASKS : WANG_MASKS;
export function rotateTileMask(mask: number, turns = 1) {
    const n = ((turns % 4) + 4) % 4, edges = mask & 15, corners = mask >> 4 & 15;
    return ((edges << n | edges >> (4 - n)) & 15) | (((corners << n | corners >> (4 - n)) & 15) << 4);
}
const integer = (v: unknown, initial: number, low: number, high: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(low, Math.min(high, Math.round(v))) : initial;
export function parseTileDraft(raw: string | null): TileDraft {
    let v: any = {}; try { v = JSON.parse(raw || '{}') || {}; } catch { /* Empty workspace. */ }
    const width = integer(v.width, 16, 2, 64), height = integer(v.height, 12, 2, 64);
    const terrains = [0, 1].map(index => {
        const t = v.terrains?.[index] || {}, mapping: TileTerrain['mapping'] = { blob: {}, wang: {} };
        for (const relation of ['blob', 'wang'] as const) for (const mask of tileShapes(relation)) {
            const transform = t.mapping?.[relation]?.[mask]; if (!transform || typeof transform !== 'object') continue;
            mapping[relation][mask] = { cell: integer(transform.cell, -1, -1, 4095), turns: integer(transform.turns, 0, 0, 3), flipX: transform.flipX === true, flipY: transform.flipY === true };
        }
        return { name: typeof t.name === 'string' ? t.name.slice(0, 40) : `地形 ${index ? 'B' : 'A'}`, color: /^#[\da-f]{6}$/i.test(t.color) ? t.color : index ? '#bd9a61' : '#648a66', source: parseProcessDraft(JSON.stringify({ source: t.source })).source,
            cellSize: integer(t.cellSize, 32, 1, 1024), margin: integer(t.margin, 0, 0, 1024), gap: integer(t.gap, 0, 0, 256), mapping };
    });
    return { title: typeof v.title === 'string' ? v.title.slice(0, 100) : '我的瓦片地图', relation: v.relation === 'wang' ? 'wang' : 'blob', width, height, tileSize: integer(v.tileSize, 32, 8, 128), wrap: v.wrap === true,
        cells: Array.from({ length: width * height }, (_, i) => v.cells?.[i] === 0 || v.cells?.[i] === 1 ? v.cells[i] : -1), terrains, resultId: typeof v.resultId === 'string' ? v.resultId : '' };
}
export function parseTileRecipe(value: unknown): TileRecipe | null {
    const v = value as TileRecipe, d = v?.draft;
    if (!d || !['blob', 'wang'].includes(d.relation) || !Number.isInteger(d.width) || !Number.isInteger(d.height) || d.width < 2 || d.height < 2 || d.width > 64 || d.height > 64 || !Array.isArray(d.cells) || d.cells.length !== d.width * d.height || d.cells.some(cell => ![-1, 0, 1].includes(cell)) || !Array.isArray(d.terrains) || d.terrains.length !== 2) return null;
    return { draft: parseTileDraft(JSON.stringify(d)) };
}
export function tileSourceGrid(terrain: TileTerrain) {
    const step = terrain.cellSize + terrain.gap, columns = terrain.source ? Math.max(0, Math.floor((terrain.source.width - 2 * terrain.margin + terrain.gap) / step)) : 0, rows = terrain.source ? Math.max(0, Math.floor((terrain.source.height - 2 * terrain.margin + terrain.gap) / step)) : 0;
    return { columns, rows, count: Math.min(4096, columns * rows) };
}
export function tileAssignment(terrain: TileTerrain, relation: TileRelation, mask: number): TileTransform {
    return terrain.mapping[relation][normalizeTileMask(mask, relation)] || { cell: tileShapes(relation).indexOf(normalizeTileMask(mask, relation)), turns: 0, flipX: false, flipY: false };
}
export function tileSourceRect(terrain: TileTerrain, index: number) {
    const grid = tileSourceGrid(terrain); return index < 0 || index >= grid.count || !Number.isInteger(index) ? null : { x: terrain.margin + index % grid.columns * (terrain.cellSize + terrain.gap), y: terrain.margin + Math.floor(index / grid.columns) * (terrain.cellSize + terrain.gap), width: terrain.cellSize, height: terrain.cellSize };
}
export function tileMask(draft: TileDraft, x: number, y: number) {
    const terrain = draft.cells[y * draft.width + x]; if (terrain < 0) return 0;
    let mask = 0;
    TILE_NEIGHBORS.forEach((offset, i) => { let xx = x + offset.x, yy = y + offset.y; if (draft.wrap) { xx = (xx + draft.width) % draft.width; yy = (yy + draft.height) % draft.height; } if (xx >= 0 && yy >= 0 && xx < draft.width && yy < draft.height && draft.cells[yy * draft.width + xx] === terrain) mask |= 1 << i; });
    return normalizeTileMask(mask, draft.relation);
}
export function resizeTileMap(draft: TileDraft, width: number, height: number): TileDraft {
    if (![width, height].every(n => Number.isInteger(n) && n >= 2 && n <= 64)) throw new Error('地图格数需在 2 至 64 之间。');
    return { ...draft, width, height, cells: Array.from({ length: width * height }, (_, i) => i % width < draft.width && Math.floor(i / width) < draft.height ? draft.cells[Math.floor(i / width) * draft.width + i % width] : -1) };
}
export function tileLine(from: TilePoint, to: TilePoint): TilePoint[] {
    if (![from.x, from.y, to.x, to.y].every(Number.isInteger) || Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) > 64) throw new Error('画笔格点超出地图范围。');
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    return Array.from({ length: steps + 1 }, (_, i) => steps ? { x: Math.round((from.x * (steps - i) + to.x * i) / steps), y: Math.round((from.y * (steps - i) + to.y * i) / steps) } : { ...from });
}
export function tilePointAt(width: number, height: number, u: number, v: number): TilePoint | null {
    return u >= 0 && v >= 0 && u < 1 && v < 1 ? { x: Math.floor(u * width), y: Math.floor(v * height) } : null;
}
export function tileSourceAt(terrain: TileTerrain, x: number, y: number) {
    const grid = tileSourceGrid(terrain), step = terrain.cellSize + terrain.gap, xx = x - terrain.margin, yy = y - terrain.margin, col = Math.floor(xx / step), row = Math.floor(yy / step), index = row * grid.columns + col;
    return xx < 0 || yy < 0 || col >= grid.columns || row >= grid.rows || xx % step >= terrain.cellSize || yy % step >= terrain.cellSize || index >= grid.count ? null : index;
}
export function paintTileLine(cells: number[], width: number, height: number, from: TilePoint, to: TilePoint, terrain: number, brush = 1) {
    const low = -Math.floor((brush - 1) / 2), high = low + brush;
    for (const p of tileLine(from, to)) for (let oy = low; oy < high; oy++) for (let ox = low; ox < high; ox++) { const x = p.x + ox, y = p.y + oy; if (x >= 0 && y >= 0 && x < width && y < height) cells[y * width + x] = terrain; }
}
export function tileProblem(draft: TileDraft) {
    if (draft.width * draft.height * draft.tileSize ** 2 > 16777216) return '地图导出超过 1677 万像素，请降低地图格数或输出单格尺寸。';
    if (!draft.cells.some(cell => cell >= 0)) return '请先在地图上绘制地形。';
    for (let y = 0; y < draft.height; y++) for (let x = 0; x < draft.width; x++) {
        const terrain = draft.terrains[draft.cells[y * draft.width + x]]; if (!terrain?.source) continue;
        const mask = tileMask(draft, x, y), assignment = tileAssignment(terrain, draft.relation, mask); if (!tileSourceRect(terrain, assignment.cell)) return `${terrain.name} 的形状 #${tileShapes(draft.relation).indexOf(mask)} 尚未对应有效的源图格，请在图块关系中调整。`;
    }
    return '';
}
export function tileMapManifest(draft: TileDraft) {
    const shapes = tileShapes(draft.relation);
    return { format: 'atelier-tile-map', version: 1, width: draft.width, height: draft.height, tileSize: draft.tileSize, wrap: draft.wrap, relation: draft.relation, atlasTransformsBaked: true, sourceTransformOrder: 'flip-source-axes-then-clockwise-quarter-turns', neighborBits: Object.fromEntries(TILE_NEIGHBORS.map((n, i) => [n.name, 1 << i])),
        terrains: draft.terrains.map((terrain, i) => ({ name: terrain.name, kind: terrain.source ? 'tileset' : 'color-guide', atlas: `atlas/${i}.png`, columns: draft.relation === 'blob' ? 8 : 4, shapes: shapes.map((mask, id) => ({ id, mask, ...tileAssignment(terrain, draft.relation, mask), available: !terrain.source || !!tileSourceRect(terrain, tileAssignment(terrain, draft.relation, mask).cell) })) })),
        cells: draft.cells.map((terrain, i) => { if (terrain < 0) return null; const mask = tileMask(draft, i % draft.width, Math.floor(i / draft.width)); return { terrain, id: shapes.indexOf(mask), mask }; }) };
}
export function tileProject(draft: TileDraft, sourceFiles: (string | undefined)[]) {
    return { format: 'atelier-tile-adjust', version: 1, draft: { ...draft, resultId: '', terrains: draft.terrains.map((terrain, i) => ({ ...terrain, source: undefined, file: sourceFiles[i], sourceWidth: terrain.source?.width, sourceHeight: terrain.source?.height })) } };
}
