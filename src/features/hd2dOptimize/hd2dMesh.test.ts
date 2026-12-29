import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Int16BufferAttribute, Matrix4, PlaneGeometry, Uint16BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { analyzeHd2dGeometry, connectedHd2dFaces, editHd2dGeometry, hd2dBoundaryLoops, selectHd2dFaces, shortestHd2dVertexPath, splitHd2dGeometry } from './hd2dMesh';

const all = (g: BufferGeometry) => Array.from({ length: (g.index?.count ?? g.getAttribute('position').count) / 3 }, (_, i) => i);
const geometry = (positions: number[], indices: number[]) => new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3)).setIndex(indices);
const selectedNormal = (g: BufferGeometry, target: Vector3) => {
    const p = g.getAttribute('position'), ids = g.index!;
    return all(g).filter(face => { const [a, b, c] = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(p, ids.getX(face * 3 + j))); return b.sub(a).cross(c.sub(a)).normalize().dot(target) > .99; });
};

describe('HD2D geometry diagnostics and selection', () => {
    it('measures actual closed volume through UV and hard-normal seams and rejects open or inconsistent volume', () => {
        const box = new BoxGeometry(2, 3, 4).translate(10000, 20000, -30000), before = box.getAttribute('position').array.slice(), report = analyzeHd2dGeometry(box);
        expect(report).toMatchObject({ triangles: 12, components: 1, size: [2, 3, 4], area: 52, volume: 24, boundaryEdges: [], nonManifoldEdges: [], inconsistentEdges: [] });
        const open = editHd2dGeometry(box, [0], { type: 'delete' }); expect(analyzeHd2dGeometry(open).volume).toBeNull(); expect(analyzeHd2dGeometry(open).boundaryEdges).toHaveLength(3);
        const flipped = editHd2dGeometry(box, [0], { type: 'flip' }); expect(analyzeHd2dGeometry(flipped).inconsistentEdges).toHaveLength(3); expect(analyzeHd2dGeometry(flipped).volume).toBeNull();
        expect(box.getAttribute('position').array).toEqual(before);
    });
    it('detects degenerates and nonmanifold edges without confusing boundary-only surfaces', () => {
        const g = geometry([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1], [0, 1, 2, 1, 0, 3, 0, 1, 4, 0, 0, 1]);
        expect(analyzeHd2dGeometry(g).nonManifoldEdges).toContainEqual([0, 1]); expect(selectHd2dFaces(g, [], 'degenerate')).toEqual([3]);
        expect(selectHd2dFaces(g, [], 'nonmanifold')).toEqual([0, 1, 2, 3]); expect(editHd2dGeometry(g, [], { type: 'removeDegenerate' }).index?.count).toBe(9);
    });
    it('expands by topology, normal, material and erodes one simultaneous ring', () => {
        const box = new BoxGeometry();
        expect(selectHd2dFaces(box, [0], 'normal')).toEqual([0, 1]); expect(selectHd2dFaces(box, [0], 'material')).toEqual([0, 1]);
        expect(selectHd2dFaces(box, [0], 'connected')).toHaveLength(12); expect(selectHd2dFaces(box, [0], 'grow')).toHaveLength(4);
        expect(selectHd2dFaces(box, all(box), 'shrink')).toHaveLength(12);
        const grid = new PlaneGeometry(2, 2, 3, 3); expect(selectHd2dFaces(grid, all(grid), 'shrink')).toHaveLength(8);
    });
    it('finds paths across normal seams and returns no path between separate shells', () => {
        const box = new BoxGeometry(), path = shortestHd2dVertexPath(box, 0, 5); expect(path[0]).toBe(0); expect(path.at(-1)).toBe(5);
        const positions = box.getAttribute('position'), same = Array.from({ length: positions.count }, (_, i) => i).find(i => i && new Vector3().fromBufferAttribute(positions, i).equals(new Vector3().fromBufferAttribute(positions, 0)))!;
        expect(shortestHd2dVertexPath(box, 0, same)).toEqual([0, same]);
        const g = mergeGeometries([new PlaneGeometry(), new PlaneGeometry().translate(3, 0, 0)]); expect(shortestHd2dVertexPath(g, 0, 4)).toEqual([]);
        expect(() => shortestHd2dVertexPath(g, -1, 0)).toThrow('路径端点');
    });
    it('splits actual connected shells and keeps material, UV, skin and morph arrays aligned', () => {
        const g = mergeGeometries([new BoxGeometry(), new BoxGeometry().translate(4, 0, 0)], true), count = g.getAttribute('position').count;
        g.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(count * 4), 4)); g.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
        g.morphAttributes.position = [g.getAttribute('position').clone()]; g.morphTargetsRelative = true;
        expect(connectedHd2dFaces(g)).toHaveLength(2); const parts = splitHd2dGeometry(g); expect(parts).toHaveLength(2);
        for (const [i, part] of parts.entries()) { expect(analyzeHd2dGeometry(part).volume).toBeCloseTo(1); expect(part.groups).toEqual([{ start: 0, count: 36, materialIndex: i }]); expect(part.getAttribute('uv').count).toBe(24); expect(part.getAttribute('skinIndex').array).toBeInstanceOf(Uint16Array); expect(part.morphAttributes.position[0].count).toBe(24); expect(part.morphTargetsRelative).toBe(true); }
        expect(() => editHd2dGeometry(g, [0], { type: 'extrude', distance: 1 })).toThrow('绑定关系');
        expect(editHd2dGeometry(g, [0], { type: 'delete' }).morphAttributes.position[0].count).toBeGreaterThan(0);
    });
});

describe('HD2D independent modeling operators', () => {
    it('extrudes a contiguous region keeping UV values, material groups, winding and a closed solid', () => {
        const box = new BoxGeometry(), top = selectedNormal(box, new Vector3(0, 1, 0)), result = editHd2dGeometry(box, top, { type: 'extrude', distance: .5 });
        const report = analyzeHd2dGeometry(result); expect(report.triangles).toBe(20); expect(report.volume).toBeCloseTo(1.5); expect(report.boundaryEdges).toEqual([]); expect(report.inconsistentEdges).toEqual([]); expect(report.size).toEqual([1, 1.5, 1]);
        expect(result.getAttribute('uv').count).toBe(result.getAttribute('position').count); expect(new Set(result.groups.map(group => group.materialIndex)).size).toBe(6); expect(analyzeHd2dGeometry(box).volume).toBe(1);
    });
    it('insets coplanar regions and creates an actual sloped face bevel', () => {
        const box = new BoxGeometry(), top = selectedNormal(box, new Vector3(0, 1, 0));
        const inset = editHd2dGeometry(box, top, { type: 'inset', amount: .1 }); expect(analyzeHd2dGeometry(inset).volume).toBeCloseTo(1); expect(analyzeHd2dGeometry(inset).triangles).toBe(20);
        const bevel = editHd2dGeometry(box, top, { type: 'bevel', amount: .1, distance: .2 }); expect(analyzeHd2dGeometry(bevel).volume).toBeGreaterThan(1); expect(analyzeHd2dGeometry(bevel).boundaryEdges).toEqual([]);
        expect(() => editHd2dGeometry(box, selectHd2dFaces(box, [0], 'grow'), { type: 'inset', amount: .2 })).toThrow('共面');
    });
    it('subdivides selected triangles with transition faces instead of introducing T-junctions', () => {
        const box = new BoxGeometry(), result = editHd2dGeometry(box, [0], { type: 'subdivide' }), report = analyzeHd2dGeometry(result);
        expect(report.triangles).toBeGreaterThan(15); expect(report.boundaryEdges).toEqual([]); expect(report.inconsistentEdges).toEqual([]); expect(report.degenerateFaces).toEqual([]); expect(report.volume).toBeCloseTo(1);
        const p = result.getAttribute('position'), uv = result.getAttribute('uv'); expect(uv.count).toBe(p.count); for (let i = 0; i < uv.count; i++) { expect(uv.getX(i)).toBeGreaterThanOrEqual(0); expect(uv.getX(i)).toBeLessThanOrEqual(1); }
    });
    it('knife cuts interpolate texture coordinates and preserve both sides without duplicated coplanar faces', () => {
        const plane = new PlaneGeometry(2, 2), both = editHd2dGeometry(plane, [], { type: 'cut', normal: [1, 0, 0], constant: 0, keep: 'both' });
        expect(analyzeHd2dGeometry(both).area).toBeCloseTo(4); expect(analyzeHd2dGeometry(both).nonManifoldEdges).toEqual([]); expect(analyzeHd2dGeometry(both).degenerateFaces).toEqual([]);
        const positive = editHd2dGeometry(plane, [], { type: 'cut', normal: [1, 0, 0], constant: 0, keep: 'positive' }); expect(analyzeHd2dGeometry(positive).area).toBeCloseTo(2);
        const p = positive.getAttribute('position'), uv = positive.getAttribute('uv'); for (let i = 0; i < p.count; i++) expect(uv.getX(i)).toBeCloseTo((p.getX(i) + 1) / 2);
        const coplanar = editHd2dGeometry(plane, [], { type: 'cut', normal: [0, 0, 1], constant: 0, keep: 'both' }); expect(coplanar.index?.count).toBe(plane.index?.count);
    });
    it('fills a missing planar cap with correct winding and bridges two boundary loops into a solid', () => {
        const box = new BoxGeometry(), top = selectedNormal(box, new Vector3(0, 1, 0)), open = editHd2dGeometry(box, top, { type: 'delete' });
        expect(hd2dBoundaryLoops(open)).toHaveLength(1); const filled = editHd2dGeometry(open, [], { type: 'fillHoles' }); expect(analyzeHd2dGeometry(filled).volume).toBeCloseTo(1); expect(analyzeHd2dGeometry(filled).inconsistentEdges).toEqual([]);
        const a = new PlaneGeometry(2, 2).translate(0, 0, 1), b = new PlaneGeometry(2, 2).rotateY(Math.PI), caps = mergeGeometries([a, b]), loops = hd2dBoundaryLoops(caps);
        expect(loops).toHaveLength(2); const bridge = editHd2dGeometry(caps, [], { type: 'bridge', loopA: loops[0], loopB: loops[1] }); expect(analyzeHd2dGeometry(bridge).volume).toBeCloseTo(4); expect(analyzeHd2dGeometry(bridge).inconsistentEdges).toEqual([]);
    });
    it('edits only selected vertices, moves seam duplicates together, and supports smooth proportional falloff', () => {
        const grid = new PlaneGeometry(2, 2, 2, 2), p = grid.getAttribute('position'); p.setZ(4, 1);
        const smoothed = editHd2dGeometry(grid, all(grid), { type: 'smooth', iterations: 1, strength: 1, lockBoundary: true }); expect(smoothed.getAttribute('position').getZ(4)).toBeCloseTo(0); expect(grid.getAttribute('position').getZ(4)).toBe(1);
        const flattened = editHd2dGeometry(grid, all(grid), { type: 'flatten', axis: 'z' }); expect(flattened.getAttribute('position').getZ(0)).toBeCloseTo(1 / 9);
        const translated = editHd2dGeometry(grid, [0], { type: 'transform', matrix: new Matrix4().makeTranslation(0, 0, 2).toArray(), proportionalRadius: 4 }); expect(translated.getAttribute('position').getZ(8)).toBeGreaterThan(0); expect(translated.getAttribute('position').getZ(8)).toBeLessThan(2);
        const inflated = editHd2dGeometry(new BoxGeometry(), [0, 1], { type: 'inflate', distance: .1 }); expect(analyzeHd2dGeometry(inflated).boundaryEdges).toEqual([]);
    });
    it('welds duplicated vertices without erasing a texture seam', () => {
        const plain = new PlaneGeometry().toNonIndexed(), welded = editHd2dGeometry(plain, [], { type: 'weld', tolerance: 1e-6 }); expect(welded.getAttribute('position').count).toBe(4);
        const seam = plain.clone(); seam.getAttribute('uv').setXY(3, .3, .4); expect(editHd2dGeometry(seam, [], { type: 'weld', tolerance: 1e-6 }).getAttribute('position').count).toBe(5);
    });
    it('transforms an explicit vertex selection without moving the rest of its face', () => {
        const grid = new PlaneGeometry(2, 2, 2, 2), matrix = new Matrix4().makeTranslation(0, 0, 2).toArray();
        const result = editHd2dGeometry(grid, [], { type: 'transform', vertices: [4], matrix });
        const positions = result.getAttribute('position');
        for (let i = 0; i < positions.count; i++) expect(positions.getZ(i)).toBe(i === 4 ? 2 : 0);
        expect(grid.getAttribute('position').getZ(4)).toBe(0);
        expect(() => editHd2dGeometry(grid, [], { type: 'transform', vertices: [99], matrix })).toThrow();
    });
    it('promotes imported quantized positions before extrusion so coordinates are not clamped', () => {
        const plane = new PlaneGeometry(2, 2), p = plane.getAttribute('position');
        plane.setAttribute('position', new Int16BufferAttribute(Array.from(p.array, v => v * 32767), 3, true));
        const result = editHd2dGeometry(plane, all(plane), { type: 'extrude', distance: 2 });
        expect(result.getAttribute('position').array).toBeInstanceOf(Float32Array); expect(analyzeHd2dGeometry(result).bounds.max[2]).toBe(2);
        expect(analyzeHd2dGeometry(editHd2dGeometry(plane, all(plane), { type: 'extrude', distance: 0 })).degenerateFaces).toEqual([]);
    });
    it('revolves a profile into a closed manifold surface and validates segment count', () => {
        const profile = new PlaneGeometry(.4, .4).translate(1, 0, 0), result = editHd2dGeometry(profile, all(profile), { type: 'revolve', axis: 'y', angle: 360, segments: 16 });
        const report = analyzeHd2dGeometry(result); expect(report.triangles).toBe(128); expect(report.boundaryEdges).toEqual([]); expect(report.inconsistentEdges).toEqual([]); expect(report.volume).toBeGreaterThan(.8);
        expect(() => editHd2dGeometry(profile, all(profile), { type: 'revolve', axis: 'y', angle: 360, segments: 0 })).toThrow('分段');
    });
});
