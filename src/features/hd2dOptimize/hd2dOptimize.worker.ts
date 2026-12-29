import { Document, Logger, Primitive, PropertyType, WebIO, type JSONDocument, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, type Anisotropy, type Clearcoat, type Sheen, type Specular } from '@gltf-transform/extensions';
import { compactPrimitive, convertPrimitiveToTriangles, listTextureSlots, prune, quantize, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { HD2D_BYTE_LIMIT, parseHd2dOptions, partitionWallIndices, type Hd2dOptions, type ModelStats } from './hd2dOptimize';

export type ModelInput = { name: string; blob: Blob };
export type Hd2dRequest = { mode: 'import'; files: ModelInput[]; entry: string } | { mode: 'optimize'; source: Blob; options: Hd2dOptions };
export type Hd2dOutput = { blob: Blob; thumbnail: Blob; before: ModelStats; after: ModelStats; warnings: string[] };
type Progress = (value: number, label: string) => void;
const createIO = () => new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }).setLogger(new Logger(Logger.Verbosity.ERROR));
const array = (accessor: NonNullable<ReturnType<Primitive['getAttribute']>>) => {
    const out = new Float32Array(accessor.getCount() * accessor.getElementSize()), element: number[] = [];
    for (let i = 0; i < accessor.getCount(); i++) out.set(accessor.getElement(i, element), i * accessor.getElementSize());
    return out;
};

function checkExtensions(json: JSONDocument['json']) {
    const supported = new Set(ALL_EXTENSIONS.map(extension => extension.EXTENSION_NAME));
    const unknown = (json.extensionsUsed || []).filter(name => !supported.has(name));
    if (unknown.length) throw new Error(`模型使用暂不支持的扩展：${unknown.join('、')}。请导出标准 GLB 后重试，原始文件不会被改动。`);
    if (json.extensionsUsed?.includes('KHR_draco_mesh_compression')) throw new Error('请先将 Draco 压缩模型导出为未压缩 GLB；此工具支持普通 GLB 和 Meshopt 模型。');
    if (json.extensionsUsed?.includes('KHR_mesh_primitive_restart')) throw new Error('暂不支持带 Primitive Restart 的模型，请先转为普通三角形 GLB。');
}

/** All external data comes from the selected bundle; never fetch missing resources. */
export async function readHd2dModel(files: ModelInput[], entry: string) {
    if (!files.length || files.length > 200 || files.reduce((n, file) => n + file.blob.size, 0) > HD2D_BYTE_LIMIT) throw new Error('模型与关联资源合计不能超过 128 MB，最多 200 个文件。');
    const file = files.find(item => item.name === entry);
    if (!file || file.blob.size < 12 || !/\.(glb|gltf)$/i.test(entry)) throw new Error('请选择一个有效的 GLB 或 GLTF 模型。');
    const io = createIO(), bytes = new Uint8Array(await file.blob.arrayBuffer());
    let jsonDoc: JSONDocument;
    if (new DataView(bytes.buffer).getUint32(0, true) === 0x46546c67) jsonDoc = await io.binaryToJSON(bytes);
    else {
        const json = JSON.parse(new TextDecoder().decode(bytes)) as JSONDocument['json'];
        const resources: JSONDocument['resources'] = {};
        const normalized = (name: string) => { const parts: string[] = []; for (const part of decodeURIComponent(name).replace(/\\/g, '/').split('/')) { if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part); } return parts.join('/'); };
        const folder = entry.replace(/[^/\\]+$/, '');
        for (const def of [...json.buffers || [], ...json.images || []]) {
            if (!def.uri || def.uri.startsWith('data:')) continue;
            const path = normalized(folder + def.uri), matches = files.filter(item => normalized(item.name) === path);
            const fallbacks = files.filter(item => normalized(item.name).split('/').pop() === normalized(def.uri!).split('/').pop());
            const resource = matches[0] || (fallbacks.length === 1 ? fallbacks[0] : undefined);
            if (!resource) throw new Error(`缺少关联文件 ${def.uri}，请将 GLTF、BIN 和贴图一起选择，或拖入模型文件夹。`);
            resources[def.uri] = new Uint8Array(await resource.blob.arrayBuffer());
        }
        jsonDoc = { json, resources };
    }
    checkExtensions(jsonDoc.json);
    if (jsonDoc.json.asset?.version !== '2.0') throw new Error('仅支持 glTF 2.0 模型。');
    const vertexCount = (jsonDoc.json.meshes || []).reduce((n, mesh) => n + mesh.primitives.reduce((sum, prim) => sum + (jsonDoc.json.accessors?.[prim.attributes.POSITION]?.count || 0), 0), 0);
    if (vertexCount > 2000000) throw new Error('模型超过 200 万顶点，请先分块处理。');
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
    const document = await io.readJSON(jsonDoc);
    if (!document.getRoot().listMeshes().some(mesh => mesh.listPrimitives().some(prim => prim.getAttribute('POSITION')?.getCount()))) throw new Error('模型内没有可处理的网格。');
    // GLB has one buffer. Moving accessors leaves scenes, skins and animations intact.
    const buffers = document.getRoot().listBuffers(), buffer = buffers[0] || document.createBuffer();
    for (const accessor of document.getRoot().listAccessors()) accessor.setBuffer(buffer);
    for (const extra of buffers.slice(1)) extra.dispose();
    return { document, io };
}

export function modelStats(document: Document, bytes: number): ModelStats {
    const root = document.getRoot(); let triangles = 0, vertices = 0;
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
        triangles += triangleCount(prim);
        vertices += prim.getAttribute('POSITION')?.getCount() || 0;
    }
    return { bytes, triangles, vertices, meshes: root.listMeshes().length, textures: root.listTextures().length, textureBytes: root.listTextures().reduce((n, texture) => n + (texture.getImage()?.byteLength || 0), 0), animations: root.listAnimations().length, skins: root.listSkins().length };
}
function triangleCount(prim: Primitive) {
    const count = prim.getIndices()?.getCount() || prim.getAttribute('POSITION')?.getCount() || 0;
    return prim.getMode() === Primitive.Mode.TRIANGLES ? Math.floor(count / 3) : prim.getMode() === Primitive.Mode.TRIANGLE_STRIP || prim.getMode() === Primitive.Mode.TRIANGLE_FAN ? Math.max(0, count - 2) : 0;
}

function simplifyIndices(prim: Primitive, input: Uint32Array, ratio: number, lockBorder: boolean, lock: Uint8Array | null = null) {
    const position = array(prim.getAttribute('POSITION')!), attributes = ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1'].map(semantic => prim.getAttribute(semantic)), weights: number[] = [];
    const streams = attributes.filter((accessor): accessor is NonNullable<typeof accessor> => !!accessor);
    for (const accessor of streams) for (let i = 0; i < accessor.getElementSize(); i++) weights.push(accessor.getType() === 'VEC3' ? .25 : 1.8);
    const stride = weights.length, data = new Float32Array(prim.getAttribute('POSITION')!.getCount() * stride);
    let offset = 0;
    for (const accessor of streams) { const values = array(accessor), size = accessor.getElementSize(); for (let i = 0; i < accessor.getCount(); i++) for (let j = 0; j < size; j++) data[i * stride + offset + j] = values[i * size + j]; offset += size; }
    const target = Math.max(3, Math.floor(input.length * ratio / 3) * 3);
    if (target >= input.length) return input;
    const [output] = MeshoptSimplifier.simplifyWithAttributes(input, position, 3, data, stride, weights, lock, target, ratio < .2 ? .03 : .008, lockBorder ? ['LockBorder'] : []);
    return output.length ? output : input;
}

export async function optimizeGeometry(document: Document, options: Hd2dOptions, warnings: string[], progress: Progress) {
    await MeshoptSimplifier.ready;
    const root = document.getRoot(), skinned = new Set(root.listNodes().filter(node => node.getSkin()).map(node => node.getMesh())), animated = new Set(root.listAnimations().flatMap(animation => animation.listChannels().map(channel => channel.getTargetNode())));
    const isMoving = (node: Node): boolean => animated.has(node) || !!node.getParentNode() && isMoving(node.getParentNode()!);
    if (options.walls) {
        // Shared meshes may be mounted at different rotations: classify each instance separately.
        const seen = new Set();
        for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; if (seen.has(mesh)) { const copy = mesh.clone(); for (const prim of copy.listPrimitives()) { copy.removePrimitive(prim); copy.addPrimitive(prim.clone()); } node.setMesh(copy); if (skinned.has(mesh)) skinned.add(copy); } else seen.add(mesh); }
    }
    let skipped = 0, movingWalls = 0;
    const meshes = root.listMeshes();
    for (const [index, mesh] of meshes.entries()) {
        const nodes = root.listNodes().filter(node => node.getMesh() === mesh), moving = nodes.some(node => isMoving(node) || !!node.getExtension('EXT_mesh_gpu_instancing'));
        for (const prim of mesh.listPrimitives()) {
            if (!prim.getAttribute('POSITION') || prim.getMode() < Primitive.Mode.TRIANGLES) continue;
            // Keep deforming surfaces and metadata topology unchanged, preserving every rig/morph stream.
            if (skinned.has(mesh) || prim.listTargets().length || prim.getExtension('EXT_mesh_features')) { skipped++; continue; }
            if (prim.getMode() !== Primitive.Mode.TRIANGLES) convertPrimitiveToTriangles(prim);
            weldPrimitive(prim, { overwrite: false });
            let indices = new Uint32Array(prim.getIndices()!.getArray()!);
            if (options.walls && nodes.length && !moving) {
                const { walls, detail } = partitionWallIndices(indices, array(prim.getAttribute('POSITION')!), nodes[0].getWorldMatrix());
                if (walls.length) { const lock = new Uint8Array(prim.getAttribute('POSITION')!.getCount()); for (const i of detail) lock[i] = 1; const reduced = simplifyIndices(prim, walls, options.wallRatio, options.lockBorder, lock); indices = new Uint32Array(detail.length + reduced.length); indices.set(detail); indices.set(reduced, detail.length); }
            } else if (options.walls && moving) movingWalls++;
            if (options.simplify) indices = new Uint32Array(simplifyIndices(prim, indices, options.keepRatio, options.lockBorder));
            prim.setIndices(document.createAccessor().setType('SCALAR').setArray(indices).setBuffer(prim.getAttribute('POSITION')!.getBuffer()));
            compactPrimitive(prim);
            const packed = prim.getIndices()!; if (prim.getAttribute('POSITION')!.getCount() <= 65535) packed.setArray(new Uint16Array(packed.getArray()!));
        }
        progress(18 + (index + 1) / meshes.length * 32, '正在优化网格');
    }
    if (skipped) warnings.push(`${skipped} 个蒙皮、形变或特征网格保留了原始拓扑，以保护骨骼和形变数据。`);
    if (movingWalls) warnings.push('带动画变换或实例变换的网格跳过墙面识别；整体减面仍按所选设置处理。');
}

export function removeReflectiveMaps(document: Document) {
    for (const material of document.getRoot().listMaterials()) {
        material.setMetallicRoughnessTexture(null);
        material.getExtension<Specular>('KHR_materials_specular')?.setSpecularTexture(null).setSpecularColorTexture(null);
        material.getExtension<Clearcoat>('KHR_materials_clearcoat')?.setClearcoatTexture(null).setClearcoatRoughnessTexture(null);
        material.getExtension<Sheen>('KHR_materials_sheen')?.setSheenColorTexture(null).setSheenRoughnessTexture(null);
        material.getExtension<Anisotropy>('KHR_materials_anisotropy')?.setAnisotropyTexture(null);
    }
}

export async function compressModelTextures(document: Document, options: Hd2dOptions, warnings: string[], progress: Progress) {
    const textures = document.getRoot().listTextures();
    for (const [index, texture] of textures.entries()) {
        const image = texture.getImage(), size = texture.getSize();
        if (!image || !/^image\/(png|jpeg|webp)$/.test(texture.getMimeType()) || !size || size[0] * size[1] > 33554432) { warnings.push(`贴图 ${texture.getName() || index + 1} 保留原始编码（格式或解码尺寸不适合本地压缩）。`); continue; }
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(image)], { type: texture.getMimeType() }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        try {
            const ratio = Math.min(1, options.textureSize / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * ratio)), Math.max(1, Math.round(bitmap.height * ratio))), context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new Error('当前环境无法压缩贴图。');
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
            let alpha = false; for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) { alpha = true; break; }
            const dataMap = listTextureSlots(texture).some(slot => !/baseColorTexture|emissiveTexture|diffuseTexture|sheenColorTexture|specularColorTexture/.test(slot));
            const type = options.textureFormat === 'png' || dataMap || alpha && options.textureFormat !== 'webp' ? 'image/png' : options.textureFormat === 'webp' ? 'image/webp' : 'image/jpeg';
            const output = await canvas.convertToBlob({ type, quality: options.textureQuality });
            if (output.size < image.byteLength || ratio < 1) {
                texture.setImage(new Uint8Array(await output.arrayBuffer())).setMimeType(output.type).setURI('');
                if (output.type === 'image/webp') document.createExtension(EXTTextureWebP).setRequired(true);
            }
        } finally { bitmap.close(); }
        progress(52 + (index + 1) / Math.max(1, textures.length) * 25, '正在压缩贴图');
    }
}

/** Bounded CPU thumbnail. Textures and animation are available in the explicit 3D viewer. */
export async function modelThumbnail(document: Document): Promise<Blob> {
    const projected: { points: number[][]; depth: number; color: string }[] = [], root = document.getRoot();
    const renderCount = root.listNodes().reduce((n, node) => n + (node.getMesh()?.listPrimitives().reduce((s, prim) => s + triangleCount(prim), 0) || 0), 0), step = Math.max(1, Math.ceil(renderCount / 18000));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const node of root.listNodes()) {
        const matrix = node.getWorldMatrix();
        for (const prim of node.getMesh()?.listPrimitives() || []) {
            const position = prim.getAttribute('POSITION'); if (!position || !triangleCount(prim)) continue;
            const indices = prim.getIndices(), count = triangleCount(prim), rgb = prim.getMaterial()?.getBaseColorFactor() || [.55, .65, .72, 1];
            const corner = (triangle: number, j: number) => prim.getMode() === Primitive.Mode.TRIANGLE_FAN ? j ? triangle + j : 0 : prim.getMode() === Primitive.Mode.TRIANGLE_STRIP ? triangle + (triangle % 2 && j < 2 ? 1 - j : j) : triangle * 3 + j;
            for (let i = 0; i < count; i += step) {
                const points: number[][] = [];
                for (let j = 0; j < 3; j++) { const index = corner(i, j), v = position.getElement(indices?.getScalar(index) ?? index, []), x = matrix[0] * v[0] + matrix[4] * v[1] + matrix[8] * v[2] + matrix[12], y = matrix[1] * v[0] + matrix[5] * v[1] + matrix[9] * v[2] + matrix[13], z = matrix[2] * v[0] + matrix[6] * v[1] + matrix[10] * v[2] + matrix[14]; points.push([(x - z) * .7071, (x + z) * .35355 - y * .866, (x + z) * .6124 + y * .5]); }
                for (const p of points) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
                const a = points[1].map((v, j) => v - points[0][j]), b = points[2].map((v, j) => v - points[0][j]), nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0], light = .45 + .5 * Math.abs((nx * .3 - ny * .6 + nz * .7) / (Math.hypot(nx, ny, nz) || 1));
                projected.push({ points, depth: points.reduce((sum, p) => sum + p[2], 0), color: `rgb(${rgb.slice(0, 3).map(c => Math.round(Math.pow(c, 1 / 2.2) * 255 * light)).join(',')})` });
            }
        }
    }
    const canvas = new OffscreenCanvas(640, 480), context = canvas.getContext('2d')!;
    const scale = Math.min(560 / Math.max(1e-6, x1 - x0), 400 / Math.max(1e-6, y1 - y0));
    for (const { points, color } of projected.sort((a, b) => a.depth - b.depth)) {
        context.beginPath(); points.forEach((p, i) => context[i ? 'lineTo' : 'moveTo'](320 + (p[0] - (x0 + x1) / 2) * scale, 240 + (p[1] - (y0 + y1) / 2) * scale)); context.closePath(); context.fillStyle = color; context.fill(); context.strokeStyle = 'rgba(30,35,40,.12)'; context.lineWidth = .4; context.stroke();
    }
    return canvas.convertToBlob({ type: 'image/png' });
}

export async function processHd2d(input: Hd2dRequest, progress: Progress = () => {}): Promise<Hd2dOutput> {
    progress(3, '正在读取模型');
    const files = input.mode === 'import' ? input.files : [{ name: 'model.glb', blob: input.source }], { document, io } = await readHd2dModel(files, input.mode === 'import' ? input.entry : 'model.glb'), before = modelStats(document, files.reduce((n, file) => n + file.blob.size, 0)), warnings: string[] = [];
    const rigs = document.getRoot().listNodes().filter(node => node.getSkin()).map(node => ({ node, skin: node.getSkin()!, joints: node.getSkin()!.listJoints() }));
    if (input.mode === 'optimize') {
        const options = parseHd2dOptions(input.options); progress(15, '正在准备优化');
        if (options.removeReflections) removeReflectiveMaps(document);
        if (options.simplify || options.walls) await optimizeGeometry(document, options, warnings, progress);
        if (options.compressTextures) await compressModelTextures(document, options, warnings, progress);
        if (options.quantize) {
            progress(80, '正在量化顶点');
            // glTF permits omitted inverse bind matrices, meaning one identity per joint.
            for (const { skin, joints } of rigs) if (!skin.getInverseBindMatrices()) { const identities = new Float32Array(joints.length * 16); for (let i = 0; i < joints.length; i++) for (const d of [0, 5, 10, 15]) identities[i * 16 + d] = 1; skin.setInverseBindMatrices(document.createAccessor().setType('MAT4').setArray(identities).setBuffer(document.getRoot().listBuffers()[0])); }
            await document.transform(quantize({ pattern: /^(POSITION|NORMAL|TANGENT|TEXCOORD_\d+)$/, quantizePosition: 16, quantizeNormal: 8, quantizeTexcoord: 16, cleanup: false }));
        }
        // Quantization clones skins when correcting bind matrices; discard only the replaced skins.
        for (const skin of new Set(rigs.map(rig => rig.skin))) if (skin.listParents().every(parent => parent === document.getRoot())) skin.dispose();
        await document.transform(prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE, PropertyType.BUFFER], keepAttributes: true, keepSolidTextures: true, keepExtras: true }));
    }
    progress(88, '正在生成结构缩略图'); const thumbnail = await modelThumbnail(document);
    progress(94, '正在打包 GLB'); const bytes = await io.writeBinary(document), after = modelStats(document, bytes.byteLength);
    if (after.animations !== before.animations || rigs.some(({ node, joints }) => { const next = node.getSkin()?.listJoints(); return !next || next.length !== joints.length || next.some((joint, i) => joint !== joints[i]); })) throw new Error('模型动画或骨骼关联发生异常变化，本次结果未保存。');
    if (input.mode === 'optimize' && after.bytes >= before.bytes) warnings.push('当前结果未缩小：模型可能已压缩或体积主要来自保留的数据，可调整设置后重试。');
    progress(100, '处理完成'); return { blob: new Blob([bytes], { type: 'model/gltf-binary' }), thumbnail, before, after, warnings: [...new Set(warnings)].slice(0, 50) };
}

if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<Hd2dRequest>) => {
    try { self.postMessage(await processHd2d(event.data, (progress, label) => self.postMessage({ progress, label }))); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : '模型处理失败。' }); }
};
