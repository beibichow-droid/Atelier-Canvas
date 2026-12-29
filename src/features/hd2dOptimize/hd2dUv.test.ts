import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, BufferGeometry, BufferGeometryLoader, CanvasTexture, Float32BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshStandardMaterial, RepeatWrapping, Uint16BufferAttribute, Uint8BufferAttribute } from 'three';
import { createCanvas } from '@napi-rs/canvas';
import { analyzeUv, bakeUvTexture, cleanupUv, packUvIslands, pixelatePixels, pixelateTexture, projectUv, rebakeUvPixels, transformUv, type UvPixels } from './hd2dUv';
import { applyUvEdit } from './Hd2dUvPanel';
import { processGeometryTask, type UvTaskResult } from './hd2dGeometry.worker';
import { runUvTask } from './hd2dGeometryRuntime';

afterEach(() => vi.unstubAllGlobals());
function mesh(position: number[], uv: number[], index?: number[]) {
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(position, 3)).setAttribute('uv', new Float32BufferAttribute(uv, 2));
    if (index) geometry.setIndex(index); return geometry;
}
const quad = () => mesh([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3]);
function twoQuads() {
    return mesh([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 4, 0, 0, 5, 0, 0, 5, 1, 0, 4, 1, 0], [0, 0, .4, 0, .4, .4, 0, .4, .6, .6, 1, .6, 1, 1, .6, 1], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
}
const uvArray = (geometry: BufferGeometry) => Array.from(geometry.getAttribute('uv').array);
const colors: UvPixels = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255]) };
const texel = (pixels: UvPixels, x: number, y: number) => Array.from(pixels.data.subarray((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4));

describe('topology-aware UV diagnostics', () => {
    it('joins adjacent triangles by geometric edges, not by matching UVs on disconnected geometry or just one shared point', () => {
        const source = twoQuads();
        source.getAttribute('uv').setXY(4, 0, 0).setXY(5, .4, 0).setXY(6, .4, .4).setXY(7, 0, .4);
        const report = analyzeUv(source);
        expect(report.islands).toHaveLength(2); expect(report.islands.map(i => i.faces)).toEqual([[0, 1], [2, 3]]);
        expect(report.overlapFaces).toEqual([0, 1, 2, 3]); expect(report.problemIslands).toEqual([0, 1]);
        const touching = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0], [.5, .5, 1, .5, .5, 1, 0, .5, .5, 0], [0, 1, 2, 0, 3, 4]);
        expect(analyzeUv(touching).islands).toHaveLength(2);
        expect(analyzeUv(quad().toNonIndexed()).islands).toHaveLength(1);
        expect(analyzeUv(transformUv(quad().toNonIndexed(), { rotation: 90 })).islands).toHaveLength(1);
    });
    it('ignores a quad diagonal and touching borders but reports outside, degenerate and slanted boundary faces', () => {
        expect(analyzeUv(quad())).toMatchObject({ faceCount: 2, vertexCount: 4, outsideFaces: [], overlapFaces: [], skewFaces: [], degenerateFaces: [], overlapComplete: true });
        const rotated = transformUv(quad(), { scale: [.5, .5], rotation: 20 }); expect(analyzeUv(rotated).skewFaces).toEqual([0, 1]);
        const outside = transformUv(quad(), { offset: [2, 0] }); expect(analyzeUv(outside).outsideFaces).toEqual([0, 1]);
        const flat = transformUv(quad(), { scale: [0, 1] }); expect(analyzeUv(flat).degenerateFaces).toEqual([0, 1]);
        const invalid = quad(); invalid.getAttribute('uv').setX(1, NaN);
        expect(analyzeUv(invalid)).toMatchObject({ outsideFaces: [0], degenerateFaces: [0] });
    });
    it('bounds overlap work and explicitly reports an incomplete scan for adversarial stacks', () => {
        const positions: number[] = [], uv: number[] = [];
        for (let i = 0; i < 2200; i++) { positions.push(i * 2, 0, 0, i * 2 + 1, 0, 0, i * 2, 1, 0); uv.push(0, 0, 1, 0, 0, 1); }
        const report = analyzeUv(mesh(positions, uv)); expect(report.overlapComplete).toBe(false); expect(report.islands).toHaveLength(2200);
    });
});

describe('UV editing preserves geometry and safe pixel layout', () => {
    it('moves only the selected island, rotates around its center, snaps to pixels, and never changes the input', () => {
        const source = twoQuads(), before = uvArray(source), changed = transformUv(source, { islandIds: [0], offset: [.1, 0], rotation: 90, snap: 32 });
        expect(uvArray(source)).toEqual(before); expect(analyzeUv(changed).islands).toHaveLength(2);
        for (let i = 4; i < 8; i++) expect([changed.getAttribute('uv').getX(i), changed.getAttribute('uv').getY(i)]).toEqual([source.getAttribute('uv').getX(i), source.getAttribute('uv').getY(i)]);
        for (let i = 0; i < 4; i++) expect(changed.getAttribute('uv').getX(i) * 32).toBeCloseTo(Math.round(changed.getAttribute('uv').getX(i) * 32));
        expect(() => transformUv(source, { snap: 0 })).toThrow('参数');
    });
    it('splits box projection seams and preserves normalized attributes, interleaved attributes, morph targets and material groups', () => {
        const source = new BoxGeometry(2, 3, 4), count = source.getAttribute('position').count;
        source.setAttribute('color', new Uint8BufferAttribute(Array.from({ length: count * 3 }, (_, i) => i % 255), 3, true));
        source.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4), 4));
        const custom = new InterleavedBuffer(new Float32Array(Array.from({ length: count * 3 }, (_, i) => i)), 3);
        source.setAttribute('_custom', new InterleavedBufferAttribute(custom, 2, 1));
        source.morphAttributes.position = [new Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => i / 100), 3)]; source.morphTargetsRelative = true;
        const before = source.clone(), result = projectUv(source, 'box'), report = analyzeUv(result);
        expect(report.islands).toHaveLength(6); expect(report.overlapFaces).toEqual([]); expect(report.degenerateFaces).toEqual([]); expect(report.outsideFaces).toEqual([]); expect(report.skewFaces).toEqual([]);
        expect(result.groups).toEqual(source.groups); expect(result.morphTargetsRelative).toBe(true); expect(result.getAttribute('color').normalized).toBe(true); expect(result.getAttribute('skinIndex').array).toBeInstanceOf(Uint16Array);
        for (let corner = 0; corner < result.index!.count; corner++) {
            const old = before.index!.getX(corner), next = result.index!.getX(corner);
            for (const name of Object.keys(before.attributes)) if (name !== 'uv') for (let c = 0; c < before.attributes[name].itemSize; c++) expect(result.attributes[name].getComponent(next, c)).toBeCloseTo(before.attributes[name].getComponent(old, c));
            for (let c = 0; c < 3; c++) expect(result.morphAttributes.position![0].getComponent(next, c)).toBe(before.morphAttributes.position![0].getComponent(old, c));
        }
        expect(uvArray(source)).toEqual(uvArray(before));
    });
    it('adds per-face seams to a fully shared cube and retains identical corner positions', () => {
        const cube = mesh([-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1], [], [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
        cube.deleteAttribute('uv'); const projected = projectUv(cube);
        expect(projected.getAttribute('position').count).toBe(24); expect(analyzeUv(projected).islands).toHaveLength(6);
        for (let c = 0; c < cube.index!.count; c++) expect(projected.getAttribute('position').getX(projected.index!.getX(c))).toBe(cube.getAttribute('position').getX(cube.index!.getX(c)));
        const roundTrip = new BufferGeometryLoader().parse(projected.toJSON()); expect(analyzeUv(roundTrip).islands).toHaveLength(6);
    });
    it('separates same-axis concave projection overlaps without changing face order, skin attributes or morph targets', () => {
        const positions: number[] = [], uv: number[] = [], order: number[] = [], segments = 32;
        // A two-turn rising ribbon is connected and every face points mostly +Z, yet its XY projection covers itself.
        for (let i = 0; i <= segments; i++) for (const radius of [1, 2]) { const angle = i / segments * Math.PI * 4, x = Math.cos(angle) * radius, y = Math.sin(angle) * radius; positions.push(x, y, i * .01); uv.push(x, y); }
        for (let i = 0; i < segments; i++) { const a = i * 2; order.push(a, a + 1, a + 3, a, a + 3, a + 2); }
        const source = mesh(positions, uv, order), count = positions.length / 3;
        source.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4), 4));
        source.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
        source.morphAttributes.position = [new Float32BufferAttribute(positions.map(value => value / 10), 3)]; source.morphTargetsRelative = true;
        const unsafe = packUvIslands(source); expect(analyzeUv(unsafe).overlapFaces.length).toBeGreaterThan(0); unsafe.dispose();
        const result = projectUv(source), report = analyzeUv(result); expect(report).toMatchObject({ faceCount: segments * 2, overlapFaces: [], degenerateFaces: [], outsideFaces: [], overlapComplete: true }); expect(report.islands.length).toBeGreaterThan(1);
        for (let corner = 0; corner < order.length; corner++) { const previous = order[corner], next = result.index!.getX(corner); for (const name of ['position', 'skinIndex', 'skinWeight']) for (let c = 0; c < source.attributes[name].itemSize; c++) expect(result.attributes[name].getComponent(next, c)).toBe(source.attributes[name].getComponent(previous, c)); for (let c = 0; c < 3; c++) expect(result.morphAttributes.position![0].getComponent(next, c)).toBe(source.morphAttributes.position![0].getComponent(previous, c)); }
        const nonIndexed = projectUv(source.toNonIndexed()); expect(analyzeUv(nonIndexed)).toMatchObject({ faceCount: segments * 2, overlapFaces: [], degenerateFaces: [], outsideFaces: [], overlapComplete: true });
    });
    it('reserves a usable UV area for tiny projected decorations instead of classifying them as collapsed faces', () => {
        const source = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 2.0001, 0, 0, 2, .0001, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], [0, 1, 2, 3, 4, 5]);
        const result = projectUv(source); expect(analyzeUv(result)).toMatchObject({ faceCount: 2, overlapFaces: [], degenerateFaces: [], outsideFaces: [], overlapComplete: true });
        const original = Array.from(source.getAttribute('position').array); expect(Array.from(result.getAttribute('position').array)).toEqual(original);
        const zero = mesh([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 0, 1, 0, 0, 1], [0, 1, 2]); expect(() => projectUv(zero)).toThrow('零面积');
    });
    it('packs overlapping/outside islands and snaps only after packing; rolls back quantization that collapses triangles', () => {
        const bad = twoQuads(); bad.getAttribute('uv').setXY(4, -1, 0).setXY(5, 2, 0).setXY(6, 2, 1).setXY(7, -1, 1);
        const fixed = cleanupUv(bad, { textureSize: 64 });
        expect(fixed.report.overlapFaces).toEqual([]); expect(fixed.report.outsideFaces).toEqual([]); expect(fixed.report.degenerateFaces).toEqual([]);
        expect(fixed.steps.map(s => s.name)).toEqual(['整岛摆正', '近轴边拉直', '岛间留边排布', '像素网格吸附']);
        for (const value of uvArray(fixed.geometry)) expect(value * 64).toBeCloseTo(Math.round(value * 64));
        const thin = mesh([0, 0, 0, 1, 0, 0, 1, .0001, 0], [.1, .1, .9, .1, .9, .1001]);
        const safe = cleanupUv(thin, { textureSize: 64 });
        expect(safe.steps.find(s => s.name === '像素网格吸附')?.applied).toBe(false); expect(safe.report.degenerateFaces).toEqual([]);
        expect(analyzeUv(packUvIslands(bad)).overlapFaces).toEqual([]);
    });
});

describe('transactional UV panel and Worker integration', () => {
    function texture() {
        vi.stubGlobal('OffscreenCanvas', function(width: number, height: number) { return createCanvas(width, height); });
        const canvas = createCanvas(2, 2), context = canvas.getContext('2d'), pixels = context.createImageData(2, 2); pixels.data.set(colors.data); context.putImageData(pixels, 0, 0); return new CanvasTexture(canvas as never);
    }
    it('commits geometry and all UV0 textures atomically, retaining the original normal-map tangent basis and UV1 maps', async () => {
        const map = texture(), otherUv = texture(); otherUv.channel = 1;
        const material = new MeshStandardMaterial({ map, normalMap: map, roughnessMap: otherUv }), original = quad(); original.computeVertexNormals();
        const target = new Mesh(original, material), abort = new AbortController();
        await applyUvEdit(target, geometry => transformUv(geometry, { rotation: 90 }), 2, abort.signal);
        const changed = target.material as MeshStandardMaterial;
        expect(target.geometry).not.toBe(original); expect(changed).not.toBe(material); expect(changed.map).not.toBe(map); expect(changed.normalMap).toBe(changed.map); expect(changed.roughnessMap).toBe(otherUv);
        expect(target.geometry.getAttribute('tangent').getX(0)).toBeCloseTo(1); expect(target.geometry.getAttribute('tangent').getY(0)).toBeCloseTo(0);
        expect(uvArray(original)).toEqual(uvArray(quad())); expect(material.map).toBe(map);
        expect(Array.from(changed.map!.image.getContext('2d').getImageData(0, 0, 1, 1).data)).toEqual([0, 255, 0, 255]);
    });
    it('keeps the current model when a transformed texture is unsupported or baking is cancelled', async () => {
        const map = texture(), material = new MeshStandardMaterial({ map }), geometry = quad(), target = new Mesh(geometry, material);
        map.offset.x = .2;
        await expect(applyUvEdit(target, original => transformUv(original, { rotation: 90 }), 2, new AbortController().signal)).rejects.toThrow('贴图变换');
        expect(target.geometry).toBe(geometry); expect(target.material).toBe(material);
        map.offset.x = 0; const abort = new AbortController(), pending = applyUvEdit(target, original => transformUv(original, { rotation: 90 }), 1024, abort.signal); abort.abort();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(target.geometry).toBe(geometry); expect(target.material).toBe(material);
    });
    it('executes actual Worker UV commands and compares three real local candidates without mutating the source JSON', () => {
        const geometry = new BufferGeometry().copy(new BoxGeometry()), json = geometry.toJSON(), snapshot = JSON.stringify(json);
        const projected = processGeometryTask({ mode: 'uv', geometry: json, command: { type: 'project', projection: 'box' } }) as UvTaskResult;
        expect(projected.report).toMatchObject({ overlapFaces: [], outsideFaces: [], degenerateFaces: [] }); expect(projected.report!.islands).toHaveLength(6);
        const proposals = processGeometryTask({ mode: 'uv', geometry: json, command: { type: 'suggest', textureSize: 128 } }) as UvTaskResult;
        expect(proposals.candidates).toHaveLength(3); expect(proposals.candidates![0].score).toBeLessThanOrEqual(proposals.candidates![2].score); expect(new Set(proposals.candidates!.map(c => c.id))).toEqual(new Set(['cleanup', 'box', 'pixel']));
        expect(JSON.stringify(json)).toBe(snapshot);
    });
    it('serializes primitive subclasses as editable buffers and terminates pending UV workers on abort', async () => {
        const workers: { terminated: boolean; post: unknown }[] = [];
        vi.stubGlobal('Worker', class { onmessage?: (event: { data: unknown }) => void; onerror?: () => void; record = { terminated: false, post: undefined as unknown }; constructor() { workers.push(this.record); } postMessage(task: unknown) { this.record.post = task; } terminate() { this.record.terminated = true; } });
        const abort = new AbortController(), task = runUvTask(new BoxGeometry(), { type: 'analyze' }, abort.signal); abort.abort();
        await expect(task).rejects.toMatchObject({ name: 'AbortError' }); expect(workers[0].terminated).toBe(true); expect(workers[0].post).toMatchObject({ geometry: { type: 'BufferGeometry', data: { attributes: { position: {} } } } });
    });
});

describe('actual UV texture transfer and pixel processing', () => {
    it('reproduces an image exactly under identity UV, transfers colors under 90-degree UV rotation, and handles flipped image rows', () => {
        const source = quad(); expect(rebakeUvPixels(source, source, colors, 2).data).toEqual(colors.data);
        const rotated = transformUv(source, { rotation: 90 }), baked = rebakeUvPixels(source, rotated, colors, 2);
        expect(texel(baked, 0, 0)).toEqual([0, 255, 0, 255]); expect(texel(baked, 1, 0)).toEqual([255, 255, 0, 255]);
        expect(texel(baked, 0, 1)).toEqual([255, 0, 0, 255]); expect(texel(baked, 1, 1)).toEqual([0, 0, 255, 255]);
        const flipped = rebakeUvPixels(source, source, colors, 2, { sourceFlipY: false, targetFlipY: true });
        expect(texel(flipped, 0, 0)).toEqual([0, 0, 255, 255]);
    });
    it('samples repeated source UV and refuses ambiguous or changed face correspondence', () => {
        const source = transformUv(quad(), { offset: [1, 1] }), target = quad();
        expect(rebakeUvPixels(source, target, colors, 2, { wrapS: RepeatWrapping, wrapT: RepeatWrapping }).data).toEqual(colors.data);
        const changed = quad(); changed.getAttribute('position').setX(0, 5);
        expect(() => rebakeUvPixels(target, changed, colors, 2)).toThrow('顶点顺序');
        const overlapping = twoQuads(); overlapping.getAttribute('uv').setXY(4, 0, 0).setXY(5, .4, 0).setXY(6, .4, .4).setXY(7, 0, .4);
        expect(() => rebakeUvPixels(overlapping, overlapping, colors, 2)).toThrow('重叠');
    });
    it('preserves alpha-weighted color during pixelation and actually creates an editable baked CanvasTexture', async () => {
        const transparent: UvPixels = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]) };
        expect(Array.from(pixelatePixels(transparent, 2).data)).toEqual([255, 0, 0, 128, 255, 0, 0, 128]);
        vi.stubGlobal('OffscreenCanvas', function(width: number, height: number) { return createCanvas(width, height); });
        const canvas = createCanvas(2, 2), context = canvas.getContext('2d'), image = context.createImageData(2, 2); image.data.set(colors.data); context.putImageData(image, 0, 0);
        const texture = new CanvasTexture(canvas as never), baked = await bakeUvTexture(quad(), quad(), texture, 2);
        expect(Array.from(baked.image.getContext('2d').getImageData(0, 0, 2, 2).data)).toEqual(Array.from(colors.data));
        expect(baked).not.toBe(texture); expect(baked.generateMipmaps).toBe(false);
        const pixelated = await pixelateTexture(texture, 2, 2); expect(Array.from(pixelated.image.getContext('2d').getImageData(0, 0, 1, 1).data)).toEqual([255, 255, 0, 255]);
        texture.offset.x = .25; await expect(bakeUvTexture(quad(), quad(), texture)).rejects.toThrow('贴图变换');
    });
});
