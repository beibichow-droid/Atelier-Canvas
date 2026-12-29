import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { AnimationClip, Bone, BoxGeometry, DataTexture, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, NearestFilter, NearestMipmapNearestFilter, PlaneGeometry, RepeatWrapping, Skeleton, SkinnedMesh, Texture, Uint16BufferAttribute, Vector3, VectorKeyframeTrack } from 'three';
import { cloneEditorDocument, readEditorDocument, writeEditorDocument } from './hd2dEditorCore';
import { processGeometryTask, type GeometryTask } from './hd2dGeometry.worker';
import { buildPixelPalette, commitPixelStyle, disposePixelStyle, HD2D_PIXEL_DEFAULTS, parsePixelSettings, pixelPreset, pixelProjectionMatrix, pixelStylePixels, pixelTargetMeshes, preparePixelStyle, readPixelSettings, updatePixelSettings } from './hd2dPixelStyle';
import { analyzeUv, projectUv, texturePixels, type UvPixels } from './hd2dUv';

beforeEach(() => {
    vi.stubGlobal('OffscreenCanvas', class { constructor(width: number, height: number) { return createCanvas(width, height); } });
    vi.stubGlobal('FileReader', class {
        result: ArrayBuffer | null = null; onload: (() => void) | null = null; onloadend: (() => void) | null = null;
        readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = result; this.onload?.(); this.onloadend?.(); }); }
    });
    vi.stubGlobal('Worker', class {
        onmessage: ((event: { data: unknown }) => void) | null = null; onerror: (() => void) | null = null; stopped = false;
        postMessage(task: GeometryTask) { queueMicrotask(() => { if (this.stopped) return; try { this.onmessage?.({ data: { result: processGeometryTask(task) } }); } catch (error) { this.onmessage?.({ data: { error: (error as Error).message } }); } }); }
        terminate() { this.stopped = true; }
    });
});
afterEach(() => vi.unstubAllGlobals());
const pixels = (colors: number[][]): UvPixels => ({ width: colors.length, height: 1, data: new Uint8ClampedArray(colors.flat()) });
const rgba = (source: UvPixels, pixel = 0) => Array.from(source.data.subarray(pixel * 4, pixel * 4 + 4));
const colorSet = (source: UvPixels) => new Set(Array.from({ length: source.width * source.height }, (_, i) => rgba(source, i).slice(0, 3).join(',')));
const gradient = (seed = 0): UvPixels => ({ width: 16, height: 16, data: new Uint8ClampedArray(Array.from({ length: 256 }, (_, i) => [(i * 17 + seed) % 256, (i * 37 + seed * 2) % 256, (i * 73 + seed * 3) % 256, 255]).flat()) });
const texture = (image: UvPixels) => new DataTexture(new Uint8Array(image.data), image.width, image.height);
function pair() {
    const a = new Mesh(new PlaneGeometry(), new MeshStandardMaterial({ map: texture(gradient()) })), b = new Mesh(new PlaneGeometry(), new MeshStandardMaterial({ map: texture(gradient(19)) }));
    a.name = 'Body'; b.name = 'Cape'; b.position.set(2, 1, 0); const root = new Group(); root.add(a, b); return { root, a, b };
}
const settings = (patch: Parameters<typeof parsePixelSettings>[0] = {}) => parsePixelSettings({ ...HD2D_PIXEL_DEFAULTS, ...patch as object });

it.runIf(!!process.env.HD2D_REAL_MODEL)('projects and rebakes an explicitly supplied real model without UV defects or lost rig/animation data', async () => {
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('ProgressEvent', class extends Event { constructor(type: string, properties: object) { super(type); Object.assign(this, properties); } });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
    const { readFile } = await import('node:fs/promises'), document = await readEditorDocument(new Blob([await readFile(process.env.HD2D_REAL_MODEL!)])), meshes = pixelTargetMeshes(document.root, 'all');
    const counts = () => ({ meshes: pixelTargetMeshes(document.root, 'all').length, bones: new Set(meshes.flatMap(mesh => mesh instanceof SkinnedMesh ? mesh.skeleton.bones : [])).size, tracks: document.clips.reduce((sum, clip) => sum + clip.tracks.length, 0) }), before = counts(), tracks = document.clips.flatMap(clip => clip.tracks.map(track => ({ name: track.name, times: Array.from(track.times), values: Array.from(track.values) })));
    for (const mesh of meshes) { const projected = projectUv(mesh.geometry, 'box', pixelProjectionMatrix(document.root, mesh, 'model')), report = analyzeUv(projected); console.info('real projected UV', mesh.name, { faces: report.faceCount, islands: report.islands.length, overlap: report.overlapFaces.length, degenerate: report.degenerateFaces.length, outside: report.outsideFaces.length, complete: report.overlapComplete });
        projected.dispose(); }
    const prepared = await preparePixelStyle(document.root, settings({ mode: 'box', atlasSize: 1024, blockSize: 4, paletteSize: 32 }), new AbortController().signal);
    expect(prepared.meshCount).toBe(before.meshes); expect(prepared.previews.length).toBeGreaterThan(0); commitPixelStyle(document.root, prepared); expect(counts()).toEqual(before);
    expect(document.clips.flatMap(clip => clip.tracks.map(track => ({ name: track.name, times: Array.from(track.times), values: Array.from(track.values) })))).toEqual(tracks);
    for (const mesh of meshes) expect(analyzeUv(mesh.geometry)).toMatchObject({ overlapFaces: [], outsideFaces: [], degenerateFaces: [], overlapComplete: true });
    if (process.env.HD2D_REAL_REPORT) { const { writeFile } = await import('node:fs/promises'); await writeFile(process.env.HD2D_REAL_REPORT, JSON.stringify({ source: process.env.HD2D_REAL_MODEL, evidence: 'Node GLTFLoader with canvas shim; real model algorithm verification, not native UI evidence', before, after: counts(), textures: prepared.textureCount, animationDataUnchanged: true, meshes: meshes.map(mesh => { const report = analyzeUv(mesh.geometry); return { name: mesh.name, faces: report.faceCount, islands: report.islands.length, overlap: report.overlapFaces.length, degenerate: report.degenerateFaces.length, outside: report.outsideFaces.length, complete: report.overlapComplete }; }) }, null, 2)); }
    console.info('real box batch passed', { ...before, textures: prepared.textureCount }); disposePixelStyle(prepared);
}, 120_000);

describe('HD2D actual pixel style', () => {
    it('uses a bounded shared palette of real input colors across different textures, including dithered output', () => {
        const a = gradient(), b = gradient(19), originals = new Set([...colorSet(a), ...colorSet(b)]), palette = buildPixelPalette([a, b], 8), before = a.data.slice();
        expect(palette).toHaveLength(8); palette.forEach(color => expect(originals.has(color.join(','))).toBe(true));
        const outputs = [a, b].map(image => pixelStylePixels(image, settings({ blockSize: 1, paletteSize: 8, dither: true }), palette));
        const all = new Set(outputs.flatMap(image => [...colorSet(image)])); expect(all.size).toBeLessThanOrEqual(8); expect(all.size).toBeGreaterThan(1); expect(a.data).toEqual(before);
        expect(buildPixelPalette([a, b], 8)).toEqual(palette);
    });
    it('distinguishes representative samples from averages and preserves alpha without dark fringes', () => {
        const input = pixels([[255, 0, 0, 255], [0, 0, 255, 255]]), options = settings({ blockSize: 2, paletteSize: 0 });
        const represented = rgba(pixelStylePixels(input, options)), average = rgba(pixelStylePixels(input, { ...options, sampling: 'average' }));
        expect([[255, 0, 0, 255], [0, 0, 255, 255]]).toContainEqual(represented); expect(average).toEqual([128, 0, 128, 255]);
        const alpha = pixels([[255, 0, 0, 255], [0, 255, 0, 0]]);
        expect(rgba(pixelStylePixels(alpha, { ...options, sampling: 'average' }))).toEqual([255, 0, 0, 128]);
        expect(rgba(pixelStylePixels(alpha, { ...options, alpha: 'cutout' }))).toEqual([0, 0, 0, 0]);
    });
    it('keeps chosen styles locked against automatic suggestions while allowing UV changes', () => {
        const classic = pixelPreset(HD2D_PIXEL_DEFAULTS, 'classic'); expect(classic).toMatchObject({ blockSize: 8, paletteSize: 16, styleLocked: true });
        const advised = updatePixelSettings(classic, { blockSize: 2, paletteSize: 32, mode: 'box', styleLocked: false }, 'suggestion');
        expect(advised).toMatchObject({ blockSize: 8, paletteSize: 16, mode: 'box', styleLocked: true });
        expect(updatePixelSettings({ ...classic, styleLocked: false }, { blockSize: 2 }, 'suggestion').blockSize).toBe(2);
        expect(updatePixelSettings({ ...classic, styleLocked: false }, { sampling: 'average' }).styleLocked).toBe(true);
        expect(parsePixelSettings({ blockSize: Infinity, paletteSize: 128, atlasSize: 0 })).toEqual(HD2D_PIXEL_DEFAULTS);
    });
    it('uses distinct overall, part and world directions without changing position or morph coordinates', () => {
        const root = new Group(), mesh = new Mesh(new BoxGeometry(2, 3, 4)); root.rotation.y = Math.PI / 2; mesh.rotation.z = Math.PI / 2; root.add(mesh);
        const p = new Vector3(1, 0, 0), local = pixelProjectionMatrix(root, mesh, 'local'), model = pixelProjectionMatrix(root, mesh, 'model'), world = pixelProjectionMatrix(root, mesh, 'world');
        expect(p.clone().applyMatrix4(local).distanceTo(p)).toBe(0); expect(p.clone().applyMatrix4(model).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-10);
        expect(new Vector3(0, 0, 1).applyMatrix4(world).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-10);
        const before = mesh.geometry.getAttribute('position').array.slice(), projected = projectUv(mesh.geometry, 'box', new Matrix4().makeRotationY(Math.PI / 2));
        expect(projected.getAttribute('uv').array).not.toEqual(projectUv(mesh.geometry, 'box').getAttribute('uv').array);
        for (let i = 0; i < mesh.geometry.index!.count; i++) {
            const old = mesh.geometry.index!.getX(i), next = projected.index!.getX(i);
            expect(new Vector3().fromBufferAttribute(projected.getAttribute('position'), next)).toEqual(new Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), old));
        }
        expect(mesh.geometry.getAttribute('position').array).toEqual(before); expect(analyzeUv(projected).degenerateFaces).toEqual([]);
    });
});

describe('HD2D all-mesh preview and atomic apply', () => {
    it('previews two real textures, commits to a cloned editor document, and owns outputs after preview disposal', async () => {
        const { root, a, b } = pair(), oldA = a.material.map!, oldB = b.material.map!, oldPixels = texturePixels(oldA), prepared = await preparePixelStyle(root, settings({ paletteSize: 8, blockSize: 2, mipmaps: true }), new AbortController().signal);
        expect(prepared.meshCount).toBe(2); expect(prepared.previews).toHaveLength(2); expect(prepared.palette).toHaveLength(8); expect(a.material.map).toBe(oldA); expect(b.material.map).toBe(oldB);
        const union = new Set(prepared.previews.flatMap(value => [...colorSet(texturePixels(value.after))])); expect(union.size).toBeLessThanOrEqual(8); expect(texturePixels(prepared.previews[0].after).data).not.toEqual(oldPixels.data);
        const cloned = cloneEditorDocument({ root, clips: [] }); commitPixelStyle(cloned.root, prepared);
        const [nextA, nextB] = cloned.root.children as typeof a[]; expect(nextA.material.map).not.toBe(oldA); expect(nextB.material.map).not.toBe(oldB); expect(nextA.material.map).not.toBe(prepared.previews[0].after);
        expect(nextA.material.map!.magFilter).toBe(NearestFilter); expect(nextA.material.map!.minFilter).toBe(NearestMipmapNearestFilter); expect(readPixelSettings(cloned.root)).toEqual(prepared.settings);
        const disposal = vi.fn(); nextA.material.map!.addEventListener('dispose', disposal); disposePixelStyle(prepared); expect(disposal).not.toHaveBeenCalled(); expect(texturePixels(nextA.material.map!).data).not.toEqual(oldPixels.data); expect(texturePixels(oldA)).toEqual(oldPixels);
    });
    it('rejects a stale second mesh before touching the first, and cancelled work does not modify either source', async () => {
        const { root, a, b } = pair(), oldA = a.material, oldB = b.material, prepared = await preparePixelStyle(root, settings(), new AbortController().signal);
        b.geometry.getAttribute('position').setX(0, 42); expect(() => commitPixelStyle(root, prepared)).toThrow('变化'); expect(a.material).toBe(oldA); expect(b.material).toBe(oldB); disposePixelStyle(prepared);
        const controller = new AbortController();
        await expect(preparePixelStyle(root, settings(), controller.signal, null, done => { if (done === 1) controller.abort(); })).rejects.toThrow(); expect(a.material).toBe(oldA); expect(b.material).toBe(oldB);
    });
    it('preserves texture transforms in texture-only mode and thresholds alpha-map green independently of image alpha', async () => {
        const { root, a, b } = pair(); root.remove(b); const source = a.material.map!; source.repeat.set(2, 3); source.offset.set(.2, .3); source.channel = 1; source.wrapS = RepeatWrapping;
        a.material.alphaMap = texture(pixels([[255, 0, 255, 255], [0, 255, 0, 0]]));
        const output = await preparePixelStyle(root, settings({ blockSize: 1, alpha: 'cutout', paletteSize: 0 }), new AbortController().signal), material = output.entries[0].mesh.material as MeshStandardMaterial;
        expect(material.map!.repeat.toArray()).toEqual([2, 3]); expect(material.map!.offset.toArray()).toEqual([.2, .3]); expect(material.map!.channel).toBe(1); expect(material.map!.wrapS).toBe(RepeatWrapping);
        const mask = texturePixels(material.alphaMap!, false); expect(rgba(mask, 0)).toEqual([0, 0, 0, 255]); expect(rgba(mask, 1)).toEqual([255, 255, 255, 255]); expect(material.alphaTest).toBe(.5); expect(material.transparent).toBe(false); disposePixelStyle(output);
    });
    it('routes shared-direction box projection through the worker and rebakes both meshes before a batch commit', async () => {
        const { root, a, b } = pair(), before = a.geometry; a.rotation.z = .35; b.rotation.y = .6;
        const prepared = await preparePixelStyle(root, settings({ mode: 'box', direction: 'model', atlasSize: 128, blockSize: 4, paletteSize: 16 }), new AbortController().signal);
        expect(a.geometry).toBe(before); expect(prepared.entries).toHaveLength(2);
        for (const entry of prepared.entries) { expect(analyzeUv(entry.mesh.geometry).degenerateFaces).toEqual([]); expect(texturePixels((entry.mesh.material as MeshStandardMaterial).map!).width).toBe(128); }
        commitPixelStyle(root, prepared); expect(a.geometry).not.toBe(before); expect(texturePixels(a.material.map!).width).toBe(128); expect(texturePixels(b.material.map!).width).toBe(128); disposePixelStyle(prepared);
    });
    it('supports current-mesh selection and aborts the entire batch when a later input cannot be read', async () => {
        const { root, a, b } = pair(); expect(pixelTargetMeshes(root, 'current', b)).toEqual([b]); expect(() => pixelTargetMeshes(root, 'current', new Mesh())).toThrow('选择');
        const before = a.material; b.material.map = new Texture(); await expect(preparePixelStyle(root, settings(), new AbortController().signal)).rejects.toThrow('贴图'); expect(a.material).toBe(before);
    });
    it('processes an entire model containing an untextured mesh without failing or altering its material values', async () => {
        const { root, a, b } = pair(); b.material.map = null; b.material.color.set('#cc9944'); const before = b.material, prepared = await preparePixelStyle(root, settings(), new AbortController().signal);
        expect(prepared.meshCount).toBe(2); expect(prepared.textureCount).toBe(1); commitPixelStyle(root, prepared);
        expect(b.material.map).toBeNull(); expect(b.material.color.getHexString()).toBe('cc9944'); expect(b.material).not.toBe(before); expect(a.material.map).not.toBeNull(); disposePixelStyle(prepared);
    });
    it('retains skeleton, skin weights, morphs and animated tracks when replacing a skinned mesh UV and textures', async () => {
        const geometry = new PlaneGeometry(), count = geometry.getAttribute('position').count;
        geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count * 4 }, () => 0), 4));
        geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
        geometry.morphAttributes.position = [new Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => i % 3 === 0 ? .1 : 0), 3)]; geometry.morphTargetsRelative = true;
        const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial({ map: texture(gradient()) })), bone = new Bone(), root = new Group(); bone.name = 'Hip'; mesh.add(bone); root.add(mesh); root.updateMatrixWorld(true); mesh.bind(new Skeleton([bone]));
        const clips = [new AnimationClip('Move', 1, [new VectorKeyframeTrack('Hip.position', [0, 1], [0, 0, 0, 1, 0, 0])])], document = cloneEditorDocument({ root, clips }), target = document.root.children[0] as typeof mesh, previousSkeleton = target.skeleton, inverse = target.skeleton.boneInverses[0].clone(), track = document.clips[0].tracks[0].values.slice();
        const prepared = await preparePixelStyle(root, settings({ mode: 'box', atlasSize: 128 }), new AbortController().signal); commitPixelStyle(document.root, prepared);
        expect(target.skeleton).toBe(previousSkeleton); expect(target.skeleton.boneInverses[0]).toEqual(inverse); expect(document.clips[0].tracks[0].values).toEqual(track); expect(target.geometry.morphTargetsRelative).toBe(true);
        for (let i = 0; i < target.geometry.getAttribute('position').count; i++) { expect(target.geometry.getAttribute('skinWeight').getX(i)).toBe(1); expect(target.geometry.getAttribute('skinIndex').getX(i)).toBe(0); expect(target.geometry.morphAttributes.position![0].getX(i)).toBeCloseTo(.1); }
        const disposeGeometry = vi.fn(), disposeMaterial = vi.fn(); target.geometry.addEventListener('dispose', disposeGeometry); target.material.addEventListener('dispose', disposeMaterial); disposePixelStyle(prepared); expect(disposeGeometry).not.toHaveBeenCalled(); expect(disposeMaterial).not.toHaveBeenCalled();
    });
    it('releases replaced geometry and materials without disposing resources still used by an unselected mesh', async () => {
        const { root, a, b } = pair(); b.geometry = a.geometry; b.material = a.material; const oldGeometry = a.geometry, oldMaterial = a.material, onGeometry = vi.fn(), onMaterial = vi.fn(); oldGeometry.addEventListener('dispose', onGeometry); oldMaterial.addEventListener('dispose', onMaterial);
        const first = await preparePixelStyle(root, settings({ scope: 'current' }), new AbortController().signal, a); commitPixelStyle(root, first); expect(onGeometry).not.toHaveBeenCalled(); expect(onMaterial).not.toHaveBeenCalled(); disposePixelStyle(first);
        const second = await preparePixelStyle(root, settings({ scope: 'current' }), new AbortController().signal, b); commitPixelStyle(root, second); expect(onGeometry).toHaveBeenCalledOnce(); expect(onMaterial).toHaveBeenCalledOnce(); disposePixelStyle(second);
    });
    it('restores locked settings through two GLB save/reopen cycles and prefers newly edited root settings', async () => {
        const root = new Group(); root.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial())); root.userData.hd2dPixelSettings = pixelPreset(settings({ direction: 'world', sampling: 'average' }), 'classic');
        const first = await readEditorDocument(await writeEditorDocument({ root, clips: [] })); expect(readPixelSettings(first.root)).toEqual(root.userData.hd2dPixelSettings);
        const changed = settings({ ...readPixelSettings(first.root), blockSize: 12, direction: 'local', styleLocked: false }); first.root.userData.hd2dPixelSettings = changed;
        const second = await readEditorDocument(await writeEditorDocument(first)); expect(readPixelSettings(second.root)).toEqual(changed); expect(readPixelSettings(null)).toEqual(HD2D_PIXEL_DEFAULTS);
    });
});
