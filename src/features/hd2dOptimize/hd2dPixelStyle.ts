import { BufferGeometry, BufferGeometryLoader, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Material, Matrix4, Mesh, NearestFilter, NearestMipmapNearestFilter, Object3D, Texture } from 'three';
import { applyUvEdit } from './Hd2dUvPanel';
import { runUvTask } from './hd2dGeometryRuntime';
import { pixelsTexture, texturePixels, type UvPixels } from './hd2dUv';

export interface Hd2dPixelSettings {
    scope: 'all' | 'current'; mode: 'texture' | 'align' | 'box'; direction: 'model' | 'local' | 'world'; atlasSize: number;
    blockSize: number; paletteSize: 0 | 8 | 16 | 32; sampling: 'representative' | 'average'; alpha: 'preserve' | 'cutout';
    unifiedPalette: boolean; nearest: boolean; mipmaps: boolean; dither: boolean; styleLocked: boolean;
}
export const HD2D_PIXEL_DEFAULTS: Hd2dPixelSettings = { scope: 'all', mode: 'texture', direction: 'model', atlasSize: 1024, blockSize: 4, paletteSize: 32, sampling: 'representative', alpha: 'preserve', unifiedPalette: true, nearest: true, mipmaps: false, dither: false, styleLocked: true };
const styleFields = ['blockSize', 'paletteSize', 'sampling', 'alpha', 'unifiedPalette', 'nearest', 'mipmaps', 'dither'] as const;
export function parsePixelSettings(value: unknown): Hd2dPixelSettings {
    const p = value && typeof value === 'object' ? value as Partial<Hd2dPixelSettings> : {};
    return { scope: p.scope === 'current' ? 'current' : 'all', mode: p.mode === 'align' || p.mode === 'box' ? p.mode : 'texture', direction: p.direction === 'local' || p.direction === 'world' ? p.direction : 'model', atlasSize: [128, 256, 512, 1024, 2048, 4096].includes(p.atlasSize!) ? p.atlasSize! : 1024,
        blockSize: typeof p.blockSize === 'number' && Number.isFinite(p.blockSize) ? Math.max(1, Math.min(64, Math.round(p.blockSize))) : 4, paletteSize: [0, 8, 16, 32].includes(p.paletteSize!) ? p.paletteSize! : 32, sampling: p.sampling === 'average' ? 'average' : 'representative', alpha: p.alpha === 'cutout' ? 'cutout' : 'preserve',
        unifiedPalette: p.unifiedPalette !== false, nearest: p.nearest !== false, mipmaps: p.mipmaps === true, dither: p.dither === true && p.paletteSize !== 0, styleLocked: p.styleLocked !== false };
}
/** GLTFLoader can wrap a saved Group in a scene; the nearest saved root wins over older nested settings. */
export function readPixelSettings(root: Object3D | null): Hd2dPixelSettings {
    let level = root ? [root] : [];
    while (level.length) {
        for (const node of level) if (node.userData.hd2dPixelSettings && typeof node.userData.hd2dPixelSettings === 'object') return parsePixelSettings(node.userData.hd2dPixelSettings);
        level = level.flatMap(node => node.children);
    }
    return { ...HD2D_PIXEL_DEFAULTS };
}
/** Automatic UV advice cannot silently replace a style the user has explicitly chosen. */
export function updatePixelSettings(current: Hd2dPixelSettings, patch: Partial<Hd2dPixelSettings>, origin: 'user' | 'suggestion' = 'user') {
    const allowed = { ...patch };
    if (origin === 'suggestion' && current.styleLocked) for (const key of styleFields) delete allowed[key];
    if (origin === 'suggestion') delete allowed.styleLocked;
    if (origin === 'user' && styleFields.some(key => key in allowed) && !('styleLocked' in allowed)) allowed.styleLocked = true;
    return parsePixelSettings({ ...current, ...allowed });
}
export function pixelPreset(current: Hd2dPixelSettings, preset: 'crisp' | 'classic') {
    return updatePixelSettings(current, { blockSize: preset === 'crisp' ? 4 : 8, paletteSize: preset === 'crisp' ? 32 : 16, sampling: 'representative', nearest: true, dither: false, styleLocked: true });
}
type Color = [number, number, number];
type Sample = { color: Color; weight: number };
const colorDistance = (a: readonly number[], b: readonly number[]) => (a[0] - b[0]) ** 2 * .2126 + (a[1] - b[1]) ** 2 * .7152 + (a[2] - b[2]) ** 2 * .0722;
/** Bounded, deterministic median-cut palette; representatives are actual source colors, not invented averages. */
export function buildPixelPalette(images: UvPixels[], count: number): Color[] {
    if (![0, 8, 16, 32].includes(count)) throw new Error('色板支持原色、8、16 或 32 色。');
    if (!count) return [];
    const histogram = new Map<number, Sample>(), total = images.reduce((sum, image) => sum + image.width * image.height, 0), stride = Math.max(1, Math.ceil(total / 65_536));
    for (const image of images) {
        if (image.data.length !== image.width * image.height * 4) throw new Error('色板输入像素不完整。');
        for (let pixel = 0; pixel < image.width * image.height; pixel += stride) {
            const offset = pixel * 4, a = image.data[offset + 3]; if (!a) continue;
            const color: Color = [image.data[offset], image.data[offset + 1], image.data[offset + 2]], key = color[0] * 65536 + color[1] * 256 + color[2], previous = histogram.get(key);
            if (previous) previous.weight += a; else histogram.set(key, { color, weight: a });
        }
    }
    if (!histogram.size) return [];
    const boxes = [[...histogram.values()]];
    const extent = (box: Sample[]) => {
        const low = [255, 255, 255], high = [0, 0, 0]; let weight = 0;
        for (const sample of box) { weight += sample.weight; for (let axis = 0; axis < 3; axis++) { low[axis] = Math.min(low[axis], sample.color[axis]); high[axis] = Math.max(high[axis], sample.color[axis]); } }
        const ranges = low.map((value, axis) => (high[axis] - value) * [0.2126, .7152, .0722][axis]), axis = ranges.indexOf(Math.max(...ranges)); return { axis, weight, score: ranges[axis] * Math.sqrt(weight) };
    };
    while (boxes.length < count) {
        let chosen = -1, best = -1; boxes.forEach((box, i) => { const score = box.length > 1 ? extent(box).score : -1; if (score > best) { best = score; chosen = i; } }); if (chosen < 0) break;
        const box = boxes[chosen], { axis, weight } = extent(box); box.sort((a, b) => a.color[axis] - b.color[axis] || a.color[0] - b.color[0] || a.color[1] - b.color[1] || a.color[2] - b.color[2]);
        let split = 1, cumulative = box[0].weight; while (split < box.length - 1 && cumulative < weight / 2) cumulative += box[split++].weight;
        boxes.splice(chosen, 1, box.slice(0, split), box.slice(split));
    }
    return boxes.map(box => {
        const mean = [0, 0, 0]; let weight = 0;
        for (const sample of box) { weight += sample.weight; for (let i = 0; i < 3; i++) mean[i] += sample.color[i] * sample.weight; } for (let i = 0; i < 3; i++) mean[i] /= weight;
        return box.reduce((best, sample) => colorDistance(sample.color, mean) < colorDistance(best.color, mean) ? sample : best).color;
    });
}
function* stylePixels(source: UvPixels, options: Hd2dPixelSettings, palette: Color[]): Generator<void, UvPixels, void> {
    const { width, height, data } = source, block = options.blockSize, output = new Uint8ClampedArray(data.length);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 16_777_216 || data.length !== width * height * 4) throw new Error('颜色处理需要完整的 8 位 RGBA 贴图，最多 1600 万像素。');
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], nearestCache = new Map<number, Color>(); let budget = 0;
    for (let y = 0; y < height; y += block) {
        budget += width * block; if (budget >= 65_536) { budget = 0; yield; }
        for (let x = 0; x < width; x += block) {
            const endX = Math.min(width, x + block), endY = Math.min(height, y + block), average: Color = [0, 0, 0]; let alpha = 0, pixels = 0;
            for (let py = y; py < endY; py++) for (let px = x; px < endX; px++) { const i = (py * width + px) * 4, a = data[i + 3]; alpha += a; pixels++; for (let c = 0; c < 3; c++) average[c] += data[i + c] * a; }
            const mean: Color = alpha ? average.map(value => value / alpha) as Color : [0, 0, 0]; let color = mean;
            if (alpha && options.sampling === 'representative') {
                let best = Infinity;
                for (let py = y; py < endY; py++) for (let px = x; px < endX; px++) { const i = (py * width + px) * 4; if (!data[i + 3]) continue; const candidate: Color = [data[i], data[i + 1], data[i + 2]], distance = colorDistance(candidate, mean); if (distance < best) { color = candidate; best = distance; } }
            }
            if (alpha && palette.length) {
                const adjustment = options.dither ? (bayer[(Math.floor(y / block) % 4) * 4 + Math.floor(x / block) % 4] / 15 - .5) * 24 : 0;
                const target = color.map(value => Math.round(Math.max(0, Math.min(255, value + adjustment)))), key = target[0] * 65536 + target[1] * 256 + target[2];
                let nearest = nearestCache.get(key); if (!nearest) { nearest = palette.reduce((best, candidate) => colorDistance(candidate, target) < colorDistance(best, target) ? candidate : best); if (nearestCache.size < 65_536) nearestCache.set(key, nearest); } color = nearest;
            }
            const a = options.alpha === 'cutout' ? (alpha / pixels >= 128 ? 255 : 0) : alpha / pixels, rgba = a ? [...color, a] : [0, 0, 0, 0];
            for (let py = y; py < endY; py++) for (let px = x; px < endX; px++) output.set(rgba, (py * width + px) * 4);
        }
    }
    return { width, height, data: output };
}
export function pixelStylePixels(source: UvPixels, options: Hd2dPixelSettings, palette = buildPixelPalette([source], options.paletteSize)): UvPixels {
    const iterator = stylePixels(source, parsePixelSettings(options), palette); let next = iterator.next(); while (!next.done) next = iterator.next(); return next.value;
}
async function processPixels(source: UvPixels, options: Hd2dPixelSettings, palette: Color[], signal: AbortSignal) {
    const iterator = stylePixels(source, options, palette); let next: IteratorResult<void, UvPixels>;
    do { signal.throwIfAborted(); next = iterator.next(); if (!next.done) await new Promise<void>(resolve => setTimeout(resolve, 0)); } while (!next.done);
    signal.throwIfAborted(); return next.value;
}
async function alphaMaskPixels(source: UvPixels, block: number, signal: AbortSignal): Promise<UvPixels> {
    const { width, height, data } = source, output = new Uint8ClampedArray(data.length); let budget = 0;
    for (let y = 0; y < height; y += block) {
        budget += width * block; if (budget >= 65_536) { budget = 0; await new Promise<void>(resolve => setTimeout(resolve, 0)); signal.throwIfAborted(); }
        for (let x = 0; x < width; x += block) {
            let total = 0, count = 0;
            for (let py = y; py < Math.min(height, y + block); py++) for (let px = x; px < Math.min(width, x + block); px++) { total += data[(py * width + px) * 4 + 1]; count++; }
            const value = total / count >= 128 ? 255 : 0;
            for (let py = y; py < Math.min(height, y + block); py++) for (let px = x; px < Math.min(width, x + block); px++) output.set([value, value, value, 255], (py * width + px) * 4);
        }
    }
    signal.throwIfAborted(); return { width, height, data: output };
}
const materialsOf = (mesh: Mesh) => Array.isArray(mesh.material) ? mesh.material : [mesh.material];
const mapsOf = (material: Material) => Object.entries(material).filter(([, value]) => value instanceof Texture) as [string, Texture][];
const colorMaps = (mesh: Mesh) => materialsOf(mesh).flatMap(material => mapsOf(material).filter(([key]) => key === 'map' || key === 'emissiveMap'));
export function pixelTargetMeshes(root: Object3D, scope: Hd2dPixelSettings['scope'], selectedMesh?: Mesh | null): Mesh[] {
    const meshes: Mesh[] = []; root.traverse(object => { if (object instanceof Mesh) meshes.push(object); });
    if (scope === 'current') { if (!selectedMesh || !meshes.includes(selectedMesh)) throw new Error('请先选择要处理的网格。'); return [selectedMesh]; }
    if (!meshes.length) throw new Error('当前模型没有可处理的网格。'); if (meshes.length > 256) throw new Error('批量像素处理最多支持 256 个网格，请分批处理。'); return meshes;
}
export function pixelProjectionMatrix(root: Object3D, mesh: Mesh, direction: Hd2dPixelSettings['direction']) {
    root.updateWorldMatrix(true, true); mesh.updateWorldMatrix(true, false);
    if (direction === 'local') return new Matrix4();
    if (direction === 'world') return mesh.matrixWorld.clone();
    if (Math.abs(root.matrixWorld.determinant()) < 1e-15) throw new Error('整体模型包含零缩放，无法建立共享方向。');
    return root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
}
const imageIds = new WeakMap<object, number>(); let imageId = 1;
function meshSignature(mesh: Mesh) {
    let hash = 2166136261;
    const bytes = (array: ArrayBufferView) => { const data = new Uint8Array(array.buffer, array.byteOffset, array.byteLength); for (const value of data) hash = Math.imul(hash ^ value, 16777619); };
    if (mesh.geometry.index) bytes(mesh.geometry.index.array);
    for (const attribute of [...Object.values(mesh.geometry.attributes), ...Object.values(mesh.geometry.morphAttributes).flatMap(value => value ?? [])]) bytes('data' in attribute ? attribute.data.array : attribute.array);
    const materials = materialsOf(mesh).map(material => ({ type: material.type, name: material.name, opacity: material.opacity, alphaTest: material.alphaTest, color: 'color' in material ? (material.color as { getHex(): number }).getHex() : null, maps: mapsOf(material).map(([key, map]) => {
        const image = map.image as object | undefined; if (image && !imageIds.has(image)) imageIds.set(image, imageId++);
        return [key, image ? imageIds.get(image) : 0, map.channel, map.offset.toArray(), map.repeat.toArray(), map.rotation, map.matrix.toArray(), map.colorSpace, map.flipY];
    }) }));
    return JSON.stringify([hash >>> 0, mesh.geometry.groups, mesh.geometry.drawRange, mesh.matrixWorld.toArray(), materials]);
}
function pathTo(root: Object3D, object: Object3D) { const path: number[] = []; while (object !== root) { const parent = object.parent; if (!parent) throw new Error('目标网格已不在当前模型中。'); path.unshift(parent.children.indexOf(object)); object = parent; } return path; }
function atPath(root: Object3D, path: number[]) { let object: Object3D | undefined = root; for (const index of path) object = object?.children[index]; if (!(object instanceof Mesh)) throw new Error('模型层级已变化，请重新生成预览。'); return object; }
export interface PixelStylePreview { label: string; before: Texture; after: Texture }
interface PixelPreparedEntry { path: number[]; signature: string; mesh: Mesh }
export interface PreparedPixelStyle { settings: Hd2dPixelSettings; meshCount: number; textureCount: number; previews: PixelStylePreview[]; palette: Color[]; entries: PixelPreparedEntry[]; ownedTextures: Set<Texture>; disposed: boolean }
export function disposePixelStyle(prepared: PreparedPixelStyle) {
    if (prepared.disposed) return; prepared.disposed = true;
    for (const entry of prepared.entries) { entry.mesh.geometry.dispose(); for (const material of materialsOf(entry.mesh)) material.dispose(); }
    for (const texture of prepared.ownedTextures) texture.dispose();
}
/** Prepares every mesh and texture without touching the source. A failure or cancellation discards the entire batch. */
export async function preparePixelStyle(root: Object3D, raw: Hd2dPixelSettings, signal: AbortSignal, selectedMesh?: Mesh | null, onProgress?: (done: number, total: number, label: string) => void): Promise<PreparedPixelStyle> {
    signal.throwIfAborted(); const settings = parsePixelSettings(raw), targets = pixelTargetMeshes(root, settings.scope, selectedMesh); root.updateWorldMatrix(true, true);
    const allColorMaps = [...new Set(targets.flatMap(mesh => colorMaps(mesh).map(([, map]) => map)))];
    if (!allColorMaps.length) throw new Error('当前范围没有基础色或自发光贴图。');
    if (settings.mode !== 'texture') {
        const planned = targets.reduce((sum, mesh) => sum + new Set(materialsOf(mesh).flatMap(material => mapsOf(material).filter(([key, map]) => key !== 'envMap' && map.channel === 0).map(([, map]) => map))).size * settings.atlasSize ** 2, 0);
        if (planned > 33_554_432) throw new Error('批次重烘焙会超过 3200 万像素，请降低图集尺寸或选择单个网格。');
    }
    const inputPixels = new Map<Texture, UvPixels>(); let budget = 0;
    for (const texture of allColorMaps) { signal.throwIfAborted(); const image = texture.image as { width?: number; height?: number } | undefined; budget += (image?.width ?? 0) * (image?.height ?? 0); if (budget > 33_554_432) throw new Error('当前批次颜色贴图超过 3200 万像素，请选择单个网格或降低贴图尺寸。'); inputPixels.set(texture, texturePixels(texture, false)); }
    const palette = settings.unifiedPalette ? buildPixelPalette([...inputPixels.values()], settings.paletteSize) : [], prepared: PreparedPixelStyle = { settings, meshCount: targets.length, textureCount: allColorMaps.length, previews: [], palette, entries: [], ownedTextures: new Set(), disposed: false };
    const sharedOutputs = new Map<Texture, Texture>(), alphaOutputs = new Map<Texture, Texture>();
    try {
        for (const [index, source] of targets.entries()) {
            signal.throwIfAborted(); onProgress?.(index, targets.length, source.name || `网格 ${index + 1}`);
            const temporary = new Mesh(new BufferGeometry().copy(source.geometry), Array.isArray(source.material) ? source.material.map(material => material.clone()) : source.material.clone());
            const entry: PixelPreparedEntry = { path: pathTo(root, source), signature: meshSignature(source), mesh: temporary }; prepared.entries.push(entry);
            if (settings.mode !== 'texture') {
                if (source instanceof InstancedMesh && settings.direction !== 'local') throw new Error('实例网格共享 UV，请使用零件局部方向或先拆成独立对象。');
                const originalGeometry = temporary.geometry, originalMaterials = materialsOf(temporary);
                await applyUvEdit(temporary, async (geometry, abort) => {
                    const command = settings.mode === 'box' || !geometry.getAttribute('uv') ? { type: 'project' as const, projection: 'box' as const, projectionMatrix: pixelProjectionMatrix(root, source, settings.direction).toArray() } : { type: 'cleanup' as const, textureSize: settings.atlasSize };
                    const output = await runUvTask(geometry, command, abort); if (!output.geometry) throw new Error('UV 整理未返回几何结果。'); return new BufferGeometryLoader().parse(output.geometry);
                }, settings.atlasSize, signal);
                originalGeometry.dispose(); originalMaterials.forEach(material => material.dispose());
                for (const material of materialsOf(temporary)) for (const [, map] of mapsOf(material)) if (!materialsOf(source).some(old => mapsOf(old).some(([, previous]) => previous === map))) prepared.ownedTextures.add(map);
            }
            for (const [slot, material] of materialsOf(temporary).entries()) for (const key of ['map', 'emissiveMap']) {
                const map = (material as unknown as Record<string, unknown>)[key]; if (!(map instanceof Texture)) continue;
                const originalMap = (materialsOf(source)[slot] as unknown as Record<string, unknown>)[key] as Texture;
                let processed = settings.mode === 'texture' ? sharedOutputs.get(map) : undefined;
                if (!processed) {
                    const pixels = settings.mode === 'texture' ? inputPixels.get(map)! : texturePixels(map, false), selectedPalette = settings.unifiedPalette ? palette : buildPixelPalette([pixels], settings.paletteSize);
                    processed = pixelsTexture(await processPixels(pixels, settings, selectedPalette, signal), map); prepared.ownedTextures.add(processed);
                    processed.magFilter = settings.nearest ? NearestFilter : LinearFilter; processed.minFilter = settings.mipmaps ? (settings.nearest ? NearestMipmapNearestFilter : LinearMipmapLinearFilter) : processed.magFilter; processed.generateMipmaps = settings.mipmaps;
                    processed.userData = { ...map.userData, hd2dPixelStyle: { blockSize: settings.blockSize, paletteSize: settings.paletteSize, sampling: settings.sampling, locked: settings.styleLocked } }; processed.needsUpdate = true;
                    if (settings.mode === 'texture') sharedOutputs.set(map, processed);
                }
                (material as unknown as Record<string, unknown>)[key] = processed; material.needsUpdate = true;
                if (settings.alpha === 'cutout') { material.alphaTest = .5; material.transparent = false; material.depthWrite = true; }
                if (!prepared.previews.some(preview => preview.before === originalMap && preview.after === processed)) prepared.previews.push({ label: `${source.name || `网格 ${index + 1}`} · ${key === 'map' ? '基础色' : '自发光'}`, before: originalMap, after: processed });
            }
            if (settings.alpha === 'cutout') for (const material of materialsOf(temporary)) {
                const map = (material as unknown as Record<string, unknown>).alphaMap; if (!(map instanceof Texture)) continue;
                let output = alphaOutputs.get(map);
                if (!output) { output = pixelsTexture(await alphaMaskPixels(texturePixels(map, false), settings.blockSize, signal), map); alphaOutputs.set(map, output); prepared.ownedTextures.add(output); }
                (material as unknown as Record<string, unknown>).alphaMap = output; material.alphaTest = .5; material.transparent = false; material.depthWrite = true; material.needsUpdate = true;
            }
            onProgress?.(index + 1, targets.length, source.name || `网格 ${index + 1}`);
        }
        signal.throwIfAborted(); return prepared;
    } catch (error) { disposePixelStyle(prepared); throw error; }
}
/** Validates all source meshes before assigning anything. Copies outputs so disposing the preview cannot invalidate the document. */
export function commitPixelStyle(root: Object3D, prepared: PreparedPixelStyle) {
    if (prepared.disposed) throw new Error('预览已释放，请重新生成预览。'); root.updateWorldMatrix(true, true);
    const targets = prepared.entries.map(entry => { const mesh = atPath(root, entry.path); if (meshSignature(mesh) !== entry.signature) throw new Error('模型或贴图已变化，请重新生成预览。'); return mesh; });
    const textureCopies = new Map<Texture, Texture>(), replacements: { geometry: BufferGeometry; material: Material | Material[] }[] = [];
    try {
        for (const entry of prepared.entries) {
            const geometry = new BufferGeometry().copy(entry.mesh.geometry), materials = materialsOf(entry.mesh).map(material => { const copy = material.clone(); for (const [key, map] of mapsOf(copy)) { if (!textureCopies.has(map)) textureCopies.set(map, map.clone()); (copy as unknown as Record<string, unknown>)[key] = textureCopies.get(map); } return copy; });
            replacements.push({ geometry, material: Array.isArray(entry.mesh.material) ? materials : materials[0] });
        }
    } catch (error) { for (const replacement of replacements) { replacement.geometry.dispose(); for (const material of Array.isArray(replacement.material) ? replacement.material : [replacement.material]) material.dispose(); } for (const texture of textureCopies.values()) texture.dispose(); throw error; }
    const oldGeometry = new Set(targets.map(target => target.geometry)), oldMaterials = new Set(targets.flatMap(materialsOf));
    targets.forEach((target, i) => { target.geometry = replacements[i].geometry; target.material = replacements[i].material; }); root.userData.hd2dPixelSettings = { ...prepared.settings };
    root.traverse(object => { if (object instanceof Mesh) { oldGeometry.delete(object.geometry); materialsOf(object).forEach(material => oldMaterials.delete(material)); } });
    oldGeometry.forEach(geometry => geometry.dispose()); oldMaterials.forEach(material => material.dispose());
}
