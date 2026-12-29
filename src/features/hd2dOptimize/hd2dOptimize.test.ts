import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { Document, WebIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsSpecular } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { mkdir, writeFile } from 'node:fs/promises';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { HD2D_BALANCED, HD2D_SLIM, hd2dProblem, hd2dSignature, parseHd2dDraft, parseHd2dOptions, parseHd2dRecipe, partitionWallIndices } from './hd2dOptimize';
import { compressModelTextures, modelStats, optimizeGeometry, processHd2d, readHd2dModel } from './hd2dOptimize.worker';

const io = () => new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
beforeEach(() => {
    vi.stubGlobal('OffscreenCanvas', function(width: number, height: number) { const canvas = createCanvas(width, height), encode = canvas.convertToBlob.bind(canvas); canvas.convertToBlob = options => encode({ mime: (options as { type?: string })?.type, quality: options?.quality }); return canvas; });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
});
afterEach(() => vi.unstubAllGlobals());
const only = (patch = {}) => parseHd2dOptions({ simplify: false, walls: false, quantize: false, compressTextures: false, removeReflections: false, ...patch });
function grid(document: Document, n = 16, horizontal = false) {
    const buffer = document.getRoot().listBuffers()[0] || document.createBuffer(), positions: number[] = [], uv: number[] = [], normals: number[] = [], indices: number[] = [];
    for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { positions.push(x / n * 2 - 1, horizontal ? 1 : y / n * 2, horizontal ? y / n * 2 - 1 : 0); uv.push(x / n, y / n); normals.push(0, horizontal ? 1 : 0, horizontal ? 0 : 1); }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * (n + 1) + x; indices.push(i, i + 1, i + n + 1, i + 1, i + n + 2, i + n + 1); }
    return document.createPrimitive().setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer)).setAttribute('NORMAL', document.createAccessor().setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buffer)).setAttribute('TEXCOORD_0', document.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer)).setIndices(document.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer));
}
function fixture(n = 16) {
    const document = new Document(), mesh = document.createMesh('facade').addPrimitive(grid(document, n)), node = document.createNode('building').setMesh(mesh).setTranslation([4, 2, -3]), parent = document.createNode('site').setScale([1.2, 1.5, .8]).addChild(node);
    document.createScene('scene').addChild(parent); document.getRoot().setDefaultScene(document.getRoot().listScenes()[0]);
    return { document, mesh, node, parent };
}
const binary = async (document: Document) => new Blob([await io().writeBinary(document)], { type: 'model/gltf-binary' });
const decode = async (blob: Blob) => (await readHd2dModel([{ name: 'model.glb', blob }], 'model.glb')).document;
const worldPositions = (document: Document, morph = false) => document.getRoot().listNodes().flatMap(node => { const m = node.getWorldMatrix(); return (node.getMesh()?.listPrimitives() || []).flatMap(prim => { const p = prim.getAttribute('POSITION')!; return Array.from({ length: p.getCount() }, (_, i) => { const v = p.getElement(i, []), delta = morph ? prim.listTargets()[0]?.getAttribute('POSITION')?.getElement(i, []) : undefined; if (delta) for (let j = 0; j < 3; j++) v[j] += delta[j]; return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]; }); }); });
const geometryPoints = (prim: Primitive) => { const positions = prim.getAttribute('POSITION')!, index = prim.getIndices()!; return Array.from({ length: index.getCount() }, (_, i) => positions.getElement(index.getScalar(i), [])); };

describe('HD2D settings, drafts and Canvas SQL contract', () => {
    it('rejects stale blob leases and malformed recipes, and keeps the original asset and settings', () => {
        expect(parseHd2dDraft('{').options).toEqual(HD2D_BALANCED); expect(parseHd2dRecipe({ draft: {} })).toBeNull();
        expect(parseHd2dDraft(JSON.stringify({ source: { model: { url: 'blob:expired', name: 'bad.glb' } } })).source).toBeUndefined();
        expect(parseHd2dOptions({ keepRatio: 20, textureQuality: -1, wallRatio: NaN })).toMatchObject({ keepRatio: 1, textureQuality: .4, wallRatio: .1 });
        expect(hd2dProblem({ options: only() })).toMatch('导入');
        const edited = parseHd2dDraft(JSON.stringify({ working: { assetId: 'edited-glb', url: '', name: 'edited.glb', bytes: 42 } }));
        expect(edited.working?.assetId).toBe('edited-glb');
        expect(hd2dSignature(edited)).not.toBe(hd2dSignature({ ...edited, working: undefined }));
        expect(parseHd2dDraft(JSON.stringify({ working: { url: 'blob:expired', name: 'edit.glb' } })).working).toBeUndefined();
    });
    it('round trips full model metadata through the closed-panel packer and actual SQL upsert adapter', () => {
        const stats = { bytes: 1000, triangles: 12, vertices: 20, meshes: 1, textures: 1, textureBytes: 400, animations: 1, skins: 1 }, draft = parseHd2dDraft(JSON.stringify({ source: { model: { assetId: 'source-glb', url: '', name: 'house.glb', bytes: 1000 }, originals: [{ assetId: 'raw-glb', url: '', name: 'house.glb', bytes: 1100 }], stats }, options: HD2D_SLIM })), recipe = { version: 1 as const, draft, before: stats, after: stats, warnings: ['kept rig'] };
        const item: HistoryItem = { id: 'optimized', type: '3d', status: 'completed', modelName: '本地', url: '', time: '', _assetId: 'optimized-glb', thumbnailUrl: 'data:image/png;base64,AAAA', studioTool: 'hd2d-optimize', threeDFormat: 'glb', hd2dOptimize: recipe };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(parseHd2dRecipe(cold.hd2dOptimize)).toEqual(recipe); expect(toHistoryUpsertItem(cold)).toMatchObject({ assetId: 'optimized-glb', itemType: '3d', payload: { studioTool: 'hd2d-optimize', hd2dOptimize: recipe } });
        expect(planHistoryPersistence([item], [{ ...item, hd2dOptimize: { ...recipe, warnings: [] } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_hd2d_optimize_v1')).toBe(true);
        expect(hd2dSignature(draft)).toBe(hd2dSignature({ ...draft, resultId: 'next' })); expect(hd2dProblem(draft)).toBe(''); expect(hd2dProblem({ ...draft, options: only() })).toMatch('至少');
    });
});

describe('actual glTF model import, reduction and export', () => {
    it('reduces an indexed UV mesh, leaves input bytes untouched and opens the exported geometry with Three.js', async () => {
        const { document } = fixture(), source = await binary(document), original = await source.arrayBuffer(), output = await processHd2d({ mode: 'optimize', source, options: only({ simplify: true, keepRatio: .25, quantize: true }) });
        expect(output.after.triangles).toBeLessThan(output.before.triangles / 2); expect(output.after.bytes).toBeLessThan(output.before.bytes); expect(await source.arrayBuffer()).toEqual(original);
        const parsed = await decode(output.blob), prim = parsed.getRoot().listMeshes()[0].listPrimitives()[0]; expect(prim.getAttribute('TEXCOORD_0')?.getCount()).toBe(prim.getAttribute('POSITION')?.getCount());
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js'), { Mesh } = await import('three'), gltf = await new GLTFLoader().parseAsync(await output.blob.arrayBuffer(), ''); let triangles = 0;
        gltf.scene.traverse(object => { if (object instanceof Mesh) triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3; }); expect(triangles).toBe(output.after.triangles);
        const thumb = await loadImage(Buffer.from(await output.thumbnail.arrayBuffer())); expect([thumb.width, thumb.height]).toEqual([640, 480]);
        const folder = 'C:/Users/zxyew/Documents/画布/hd2d-optimize-fixtures-20261021'; await mkdir(folder, { recursive: true }); await writeFile(`${folder}/original.glb`, Buffer.from(original)); await writeFile(`${folder}/optimized.glb`, Buffer.from(await output.blob.arrayBuffer())); await writeFile(`${folder}/optimized.png`, Buffer.from(await output.thumbnail.arrayBuffer()));
    });
    it('classifies walls after world rotation and retains every horizontal roof triangle in wall-only mode', async () => {
        const { document, mesh } = fixture(); const roof = grid(document, 2, true); mesh.addPrimitive(roof); const roofPoints = geometryPoints(roof), before = modelStats(document, 0);
        await optimizeGeometry(document, only({ walls: true, wallRatio: .1, lockBorder: false }), [], () => {});
        expect(geometryPoints(roof)).toEqual(roofPoints); expect(modelStats(document, 0).triangles).toBeLessThan(before.triangles); expect(modelStats(document, 0).triangles).toBeGreaterThanOrEqual(roof.getIndices()!.getCount() / 3);
        const vertical = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices = new Uint32Array([0, 1, 2]), identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], rotated = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];
        expect(partitionWallIndices(indices, vertical, identity).walls.length).toBe(3); expect(partitionWallIndices(indices, vertical, rotated).detail.length).toBe(3);
    });
    it('isolates shared mesh instances before wall classification', async () => {
        const { document, mesh, parent } = fixture(8); const tilted = document.createNode('horizontal-instance').setMesh(mesh).setRotation([Math.SQRT1_2, 0, 0, Math.SQRT1_2]); parent.addChild(tilted); const count = mesh.listPrimitives()[0].getIndices()!.getCount();
        await optimizeGeometry(document, only({ walls: true, wallRatio: .1, lockBorder: false }), [], () => {});
        expect(tilted.getMesh()).not.toBe(mesh); expect(tilted.getMesh()!.listPrimitives()[0].getIndices()!.getCount()).toBe(count); expect(mesh.listPrimitives()[0].getIndices()!.getCount()).toBeLessThan(count);
    });
    it('keeps world-space positions through quantization, non-uniform scale and parent translation', async () => {
        const { document, node } = fixture(7); node.setRotation([0, Math.sin(.32), 0, Math.cos(.32)]); const expected = worldPositions(document), output = await processHd2d({ mode: 'optimize', source: await binary(document), options: only({ quantize: true }) }), actual = worldPositions(await decode(output.blob));
        expect(actual.length).toBe(expected.length); actual.forEach((p, i) => p.forEach((value, j) => expect(Math.abs(value - expected[i][j])).toBeLessThan(.0002)));
    });
    it.each(['skin', 'skin-no-bind', 'morph'])('preserves %s topology, animation channels and deformed positions', async kind => {
        const { document, mesh, node } = fixture(4), prim = mesh.listPrimitives()[0], position = prim.getAttribute('POSITION')!, buffer = position.getBuffer(), joint = document.createNode('joint'); document.getRoot().listScenes()[0].addChild(joint);
        if (kind !== 'morph') {
            const weights = new Float32Array(position.getCount() * 4); for (let i = 0; i < weights.length; i += 4) weights[i] = 1;
            prim.setAttribute('JOINTS_0', document.createAccessor().setType('VEC4').setArray(new Uint16Array(weights.length)).setBuffer(buffer)).setAttribute('WEIGHTS_0', document.createAccessor().setType('VEC4').setArray(weights).setBuffer(buffer));
            node.setSkin(document.createSkin('rig').addJoint(joint).setInverseBindMatrices(document.createAccessor().setType('MAT4').setArray(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).setBuffer(buffer)));
            if (kind === 'skin-no-bind') node.getSkin()!.setInverseBindMatrices(null);
        } else prim.addTarget(document.createPrimitiveTarget('sway').setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(new Float32Array(position.getCount() * 3).fill(.1)).setBuffer(buffer)));
        const sampler = document.createAnimationSampler('hop').setInput(document.createAccessor().setType('SCALAR').setArray(new Float32Array([0, 1])).setBuffer(buffer)).setOutput(document.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 0, 0, 1, 0])).setBuffer(buffer));
        document.createAnimation('motion').addSampler(sampler).addChannel(document.createAnimationChannel().setTargetNode(joint).setTargetPath('translation').setSampler(sampler));
        const output = await processHd2d({ mode: 'optimize', source: await binary(document), options: only({ simplify: true, walls: true, quantize: true }) }), result = await decode(output.blob), target = result.getRoot().listMeshes()[0].listPrimitives()[0];
        expect(output.after.triangles).toBe(output.before.triangles); expect(output.after.animations).toBe(1); expect(output.warnings.join('')).toMatch('保留'); expect(Array.from(result.getRoot().listAnimations()[0].listSamplers()[0].getOutput()!.getArray()!)).toEqual([0, 0, 0, 0, 1, 0]);
        if (kind !== 'morph') { expect(target.getAttribute('JOINTS_0')?.getCount()).toBe(position.getCount()); const ibm = result.getRoot().listSkins()[0].getInverseBindMatrices()!.getElement(0, []), quantized = target.getAttribute('POSITION')!; for (let i = 0; i < position.getCount(); i++) { const p = quantized.getElement(i, []), expected = position.getElement(i, []); expected.forEach((value, j) => expect(Math.abs(ibm[j] * p[0] + ibm[j + 4] * p[1] + ibm[j + 8] * p[2] + ibm[j + 12] - value)).toBeLessThan(.0001)); } }
        else { expect(target.listTargets()[0].getAttribute('POSITION')?.getCount()).toBe(position.getCount()); const expected = worldPositions(document, true); worldPositions(result, true).forEach((p, i) => p.forEach((value, j) => expect(Math.abs(value - expected[i][j])).toBeLessThan(.0002))); }
    });
    it('loads a selected external GLTF bundle without network requests and reports missing or unsupported data', async () => {
        const { document } = fixture(2), json = await io().writeJSON(document), files = [{ name: 'folder/model.gltf', blob: new Blob([JSON.stringify(json.json)]) }, ...Object.entries(json.resources).map(([name, data]) => ({ name: `folder/${name}`, blob: new Blob([new Uint8Array(data)]) }))], fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
        const imported = await processHd2d({ mode: 'import', entry: files[0].name, files }); expect(imported.after.triangles).toBe(8); expect(fetch).not.toHaveBeenCalled();
        await expect(readHd2dModel(files.slice(0, 1), files[0].name)).rejects.toThrow('缺少关联文件');
        json.json.extensionsUsed = ['UNSUPPORTED_private_extension']; await expect(readHd2dModel([{ name: 'model.gltf', blob: new Blob([JSON.stringify(json.json)]) }, ...files.slice(1)], 'model.gltf')).rejects.toThrow('暂不支持');
        await expect(readHd2dModel([{ name: 'empty.glb', blob: new Blob([new Uint8Array(2)]) }], 'empty.glb')).rejects.toThrow('有效');
        await expect(readHd2dModel([{ name: 'large.glb', blob: { size: 128 * 1024 * 1024 + 1 } as Blob }], 'large.glb')).rejects.toThrow('128 MB');
    });
    it('reads and re-exports a real Meshopt-compressed GLB', async () => {
        await MeshoptEncoder.ready; const { document } = fixture(8); document.createExtension(EXTMeshoptCompression).setRequired(true);
        const compressed = await binary(document), output = await processHd2d({ mode: 'optimize', source: compressed, options: only({ simplify: true }) }); expect((await decode(output.blob)).getRoot().listMeshes()).toHaveLength(1); expect(output.after.triangles).toBeLessThan(output.before.triangles);
    });
});

describe('texture alpha and material preservation', () => {
    it.each(['auto', 'webp'] as const)('resizes alpha textures using %s, preserves data maps and keeps base/normal maps when stripping reflections', async textureFormat => {
        const { document, mesh } = fixture(3), canvas = createCanvas(512, 256), context = canvas.getContext('2d'); context.fillStyle = '#e46432'; context.fillRect(0, 0, 250, 256);
        const png = new Uint8Array(canvas.toBuffer('image/png')), color = document.createTexture('color').setImage(png).setMimeType('image/png'), normal = document.createTexture('normal').setImage(png).setMimeType('image/png'), metal = document.createTexture('metal').setImage(png).setMimeType('image/png'), spec = document.createExtension(KHRMaterialsSpecular).createSpecular().setSpecularTexture(metal), material = document.createMaterial('stone').setBaseColorTexture(color).setNormalTexture(normal).setMetallicRoughnessTexture(metal).setExtension('KHR_materials_specular', spec);
        mesh.listPrimitives()[0].setMaterial(material);
        const output = await processHd2d({ mode: 'optimize', source: await binary(document), options: only({ compressTextures: true, textureSize: 256, textureFormat, removeReflections: true }) }), result = await decode(output.blob), mat = result.getRoot().listMaterials()[0];
        expect(mat.getBaseColorTexture()).toBeTruthy(); expect(mat.getNormalTexture()).toBeTruthy(); expect(mat.getMetallicRoughnessTexture()).toBeNull(); expect(mat.getExtension('KHR_materials_specular')?.get('specularTexture')).toBeNull(); expect(output.after.textures).toBe(2);
        const texture = mat.getBaseColorTexture()!; expect(texture.getMimeType()).toBe(textureFormat === 'webp' ? 'image/webp' : 'image/png'); expect(texture.getSize()).toEqual([256, 128]); expect(mat.getNormalTexture()!.getMimeType()).toBe('image/png'); const image = await loadImage(Buffer.from(texture.getImage()!)), decoded = createCanvas(256, 128), ctx = decoded.getContext('2d'); ctx.drawImage(image, 0, 0); expect(ctx.getImageData(220, 60, 1, 1).data[3]).toBe(0); expect(ctx.getImageData(50, 60, 1, 1).data[3]).toBe(255);
    });
    it('encodes opaque color JPEG but keeps normal map pixels lossless despite a lossy format selection', async () => {
        const { document } = fixture(2), canvas = createCanvas(512, 512), context = canvas.getContext('2d'); context.fillStyle = '#8090aa'; context.fillRect(0, 0, 512, 512); const png = new Uint8Array(canvas.toBuffer('image/png')), color = document.createTexture().setImage(png).setMimeType('image/png'), normal = document.createTexture().setImage(png).setMimeType('image/png');
        document.createMaterial().setBaseColorTexture(color).setNormalTexture(normal); await compressModelTextures(document, only({ compressTextures: true, textureSize: 256 }), [], () => {}); expect(color.getMimeType()).toBe('image/jpeg'); expect(normal.getMimeType()).toBe('image/png');
    });
});
