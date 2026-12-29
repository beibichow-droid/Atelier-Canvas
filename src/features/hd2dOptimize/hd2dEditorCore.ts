import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import { analyzeHd2dGeometry } from './hd2dMesh';

export type EditorPose = { position: number[]; quaternion: number[]; scale: number[]; morphTargetInfluences?: number[] };
export type Hd2dDocument = { root: THREE.Group; clips: THREE.AnimationClip[]; restPose?: Record<string, EditorPose>; poseEdits?: string[] };
export type EditorEnvironment = { background: string; exposure: number; light: number; grid: boolean; wireframe: boolean; orthographic: boolean };
export const EDITOR_ENVIRONMENT: EditorEnvironment = { background: '#060608', exposure: 1, light: 2.5, grid: true, wireframe: false, orthographic: false };
export const objectId = (object: THREE.Object3D): string => object.userData.hd2dId ||= crypto.randomUUID();
export function editorObjects(root: THREE.Object3D) { const objects: THREE.Object3D[] = []; root.traverse(object => { if (object !== root) objects.push(object); }); return objects; }
export const findEditorObject = (root: THREE.Object3D, id: string) => editorObjects(root).find(object => objectId(object) === id);
export const meshOf = (object?: THREE.Object3D | null) => object instanceof THREE.Mesh ? object : null;

function rootOf(object: THREE.Object3D) { while (object.parent) object = object.parent; return object; }
function trackTarget(root: THREE.Object3D, name: string) {
    const path = THREE.PropertyBinding.parseTrackName(name); let object = THREE.PropertyBinding.findNode(root, path.nodeName) as THREE.Object3D | null;
    if (path.objectName === 'bones' && object instanceof THREE.SkinnedMesh) object = object.skeleton.bones.find(bone => bone.name === path.objectIndex) || object.skeleton.bones[Number(path.objectIndex)] || null;
    return { object, path };
}
function objectPose(object: THREE.Object3D): EditorPose {
    return { position: object.position.toArray(), quaternion: object.quaternion.toArray(), scale: object.scale.toArray(), ...(object instanceof THREE.Mesh && object.morphTargetInfluences ? { morphTargetInfluences: [...object.morphTargetInfluences] } : {}) };
}
function validatedPose(pose: EditorPose): EditorPose {
    if (pose.position.length !== 3 || pose.quaternion.length !== 4 || pose.scale.length !== 3 || ![...pose.position, ...pose.quaternion, ...pose.scale].every(Number.isFinite) || pose.scale.some(value => Math.abs(value) < 1e-7)) throw new Error('位置、旋转和缩放必须是有限数值，缩放不能为零。');
    const quaternion = new THREE.Quaternion().fromArray(pose.quaternion); if (quaternion.lengthSq() < 1e-14) throw new Error('旋转四元数不能为零。');
    return { position: [...pose.position], quaternion: quaternion.normalize().toArray(), scale: [...pose.scale] };
}
function applyObjectPose(object: THREE.Object3D, pose: EditorPose) {
    object.position.fromArray(pose.position); object.quaternion.fromArray(pose.quaternion); object.scale.fromArray(pose.scale); object.updateMatrix();
}
function editorTransformPlan(document: Hd2dDocument, object: THREE.Object3D) {
    const all = new Set<THREE.Object3D>(); document.root.traverse(node => all.add(node));
    if (!all.has(object) || object === document.root) throw new Error('请选择模型内的对象进行变换。');
    const animated = new Set(document.clips.flatMap(clip => clip.tracks.flatMap(track => { const target = trackTarget(document.root, track.name); return target.object && ['position', 'quaternion', 'scale'].includes(target.path.propertyName) ? [target.object] : []; })));
    for (let node: THREE.Object3D | null = object; node && node !== document.root; node = node.parent) if (node.userData.hd2dAuthorTransform === true && !animated.has(node)) return { target: node, parent: node.parent!, branches: [] as THREE.Object3D[] };
    // Include both sides of every skin relationship, including several meshes sharing one rig.
    // Inserting an identity parent preserves each node's local animation space and inverse bind.
    const required = new Set<THREE.Object3D>(); object.traverse(node => required.add(node));
    let changed = true, rigged = false;
    while (changed) {
        changed = false;
        for (const node of all) if (node instanceof THREE.SkinnedMesh && (required.has(node) || node.skeleton.bones.some(bone => required.has(bone)))) {
            rigged = true;
            for (const member of [node, ...node.skeleton.bones]) {
                if (!all.has(member)) throw new Error('模型的骨骼引用不完整，无法一起移动角色。');
                if (!required.has(member)) { required.add(member); changed = true; }
            }
        }
    }
    if (!rigged && !animated.has(object)) return { target: object, parent: object.parent!, branches: [] as THREE.Object3D[] };
    let common = object;
    const contains = (ancestor: THREE.Object3D, node: THREE.Object3D) => { for (let current: THREE.Object3D | null = node; current; current = current.parent) if (current === ancestor) return true; return false; };
    while (![...required].every(node => contains(common, node))) common = common.parent!;
    const parent = common === document.root ? common : common.parent!, branches = common === document.root ? common.children.filter(child => [...required].some(node => contains(child, node))) : [common];
    return { target: null, parent, branches };
}
/** Null means a new identity authoring parent is needed; this read never changes the tree. */
export function readEditorTransformTarget(document: Hd2dDocument, object: THREE.Object3D): THREE.Object3D | null { return editorTransformPlan(document, object).target; }
export function readEditorTransformPose(document: Hd2dDocument, object: THREE.Object3D): EditorPose {
    const target = readEditorTransformTarget(document, object), id = target?.userData.hd2dId, rest = id && document.poseEdits?.includes(id) ? document.restPose?.[id] : undefined;
    return rest ? structuredClone(rest) : target ? objectPose(target) : { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] };
}
/** Call inside a document transaction (or on the disposable viewport clone). */
export function ensureEditorTransformTarget(document: Hd2dDocument, object: THREE.Object3D): THREE.Object3D {
    const { target, parent, branches } = editorTransformPlan(document, object);
    if (target) { const id = target.userData.hd2dId, rest = id && document.poseEdits?.includes(id) ? document.restPose?.[id] : undefined; if (rest) { applyObjectPose(target, rest); document.root.updateMatrixWorld(true); } return target; }
    const carrier = new THREE.Group(); carrier.name = `角色变换_${objectId(carrier).slice(0, 8)}`; carrier.userData.hd2dAuthorTransform = true;
    parent.add(carrier); for (const branch of branches) carrier.add(branch);
    document.restPose ||= {}; document.restPose[objectId(carrier)] = objectPose(carrier); document.root.updateMatrixWorld(true); return carrier;
}
/** Authored offsets survive animation playback and GLB save/reopen without rewriting keyframes. */
export function setEditorObjectTransform(document: Hd2dDocument, object: THREE.Object3D, pose: EditorPose): THREE.Object3D {
    const value = validatedPose(pose), target = ensureEditorTransformTarget(document, object); applyObjectPose(target, value);
    document.restPose ||= {}; document.restPose[objectId(target)] = objectPose(target); document.poseEdits = document.poseEdits?.filter(id => id !== objectId(target)); document.root.updateMatrixWorld(true); return target;
}
/** Temporary posing changes the viewport, while only inserted keys are persisted as animation. */
export function setEditorObjectPose(document: Hd2dDocument, object: THREE.Object3D, pose: EditorPose) {
    const value = validatedPose(pose); let ancestor: THREE.Object3D | null = object; while (ancestor && ancestor !== document.root) ancestor = ancestor.parent; if (!ancestor || object === document.root) throw new Error('请选择当前模型内的动画对象。');
    const id = objectId(object); document.restPose ||= {}; document.restPose[id] ||= objectPose(object); document.poseEdits = [...new Set([...(document.poseEdits || []), id])]; applyObjectPose(object, value); document.root.updateMatrixWorld(true);
}
export function clonedScene(document: Hd2dDocument) {
    const members = new Set<THREE.Object3D>(); document.root.traverse(node => members.add(node));
    for (const node of members) if (node instanceof THREE.SkinnedMesh && node.skeleton.bones.some(bone => !members.has(bone))) throw new Error('模型的骨骼引用不完整，请保留完整骨架后再编辑。');
    const root = cloneSkeleton(document.root) as THREE.Group, sourceNodes: THREE.Object3D[] = [], clonedNodes: THREE.Object3D[] = [];
    document.root.traverse(node => sourceNodes.push(node)); root.traverse(node => clonedNodes.push(node));
    const uuids = new Map(sourceNodes.map((node, index) => [node.uuid, clonedNodes[index].uuid]));
    const mapping = new Map(sourceNodes.map((node, index) => [node, clonedNodes[index]]));
    for (const source of sourceNodes) if (source instanceof THREE.DirectionalLight || source instanceof THREE.SpotLight) {
        const target = mapping.get(source.target), copy = mapping.get(source) as THREE.DirectionalLight | THREE.SpotLight;
        if (target) copy.target = target;
        else { source.target.updateWorldMatrix(true, false); copy.target.position.setFromMatrixPosition(source.target.matrixWorld); copy.target.quaternion.identity(); copy.target.scale.setScalar(1); copy.target.updateMatrixWorld(true); }
    }
    for (const object of clonedNodes) if (object instanceof THREE.SkinnedMesh) object.skeleton.boneInverses = object.skeleton.boneInverses.map(matrix => matrix.clone());
    const clips = document.clips.map(clip => {
        const copy = clip.clone(); for (const track of copy.tracks) { const name = THREE.PropertyBinding.parseTrackName(track.name).nodeName, uuid = uuids.get(name); if (uuid && track.name.startsWith(`${name}.`)) track.name = uuid + track.name.slice(name.length); }
        return copy;
    });
    return { root, clips };
}
function cloneEditorMaterial(material: THREE.Material, textures = new Map<THREE.Texture, THREE.Texture>()) {
    const copy = material.clone();
    for (const [key, value] of Object.entries(material)) if (value instanceof THREE.Texture) {
        let texture = textures.get(value); if (!texture) { texture = value.clone(); textures.set(value, texture); }
        (copy as unknown as Record<string, unknown>)[key] = texture;
    }
    return copy;
}

export async function readEditorDocument(blob: Blob): Promise<Hd2dDocument> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // Inputs are the self-contained GLB already validated by the import worker.
    loader.manager.setURLModifier(url => { if (!/^(blob:|data:)/.test(url)) throw new Error('编辑器只读取模型内嵌资源，请先完整导入 GLTF。'); return url; });
    const gltf = await loader.parseAsync(await blob.arrayBuffer(), '');
    const root = gltf.scene;
    // glTF stores material primitives as child meshes. Restore our authored static mesh identity.
    for (const group of editorObjects(root).reverse()) {
        if (!(group instanceof THREE.Group) || !group.userData.hd2dId || group.children.length < 2 || !group.parent) continue;
        if (!group.children.every(child => child instanceof THREE.Mesh && !(child instanceof THREE.SkinnedMesh) && !child.morphTargetInfluences?.length && !child.children.length && !child.userData.hd2dId && child.position.lengthSq() === 0 && child.quaternion.equals(new THREE.Quaternion()) && child.scale.equals(new THREE.Vector3(1, 1, 1)))) continue;
        const parts = [...group.children] as THREE.Mesh[];
        if (gltf.animations.some(clip => clip.tracks.some(track => parts.includes(trackTarget(root, track.name).object as THREE.Mesh)))) continue;
        const merged = mergeEditorMeshes(parts, group); merged.name = group.name; merged.userData = { ...group.userData }; merged.position.copy(group.position); merged.quaternion.copy(group.quaternion); merged.scale.copy(group.scale); merged.visible = group.visible;
        group.parent.add(merged); group.removeFromParent(); parts.forEach(part => { part.geometry.dispose(); for (const material of Array.isArray(part.material) ? part.material : [part.material]) material.dispose(); });
    }
    root.traverse(node => {
        if (!(node instanceof THREE.DirectionalLight || node instanceof THREE.SpotLight)) return;
        const saved = node.children.find(child => child.userData.hd2dLightTarget === true && child.position.equals(new THREE.Vector3(0, 0, -1)));
        if (saved && saved !== node.target) { const generated = node.target; node.target = saved; if (generated.parent === node && !generated.name && !Object.keys(generated.userData).length && !generated.children.length) node.remove(generated); }
        else if (node.target.parent !== node) { const generated = node.children.find(child => !child.name && child.constructor === THREE.Object3D && child.position.equals(new THREE.Vector3(0, 0, -1))); if (generated) node.target = generated; }
    });
    const restPose: Record<string, EditorPose> = {}, ids = new Set<string>();
    root.traverse(object => { if (ids.has(objectId(object))) object.userData.hd2dId = crypto.randomUUID(); ids.add(objectId(object)); if (!object.name) object.name = `对象_${objectId(object).slice(0, 8)}`; if (object.userData.hd2dHidden === true) object.visible = false; if ((object instanceof THREE.PointLight || object instanceof THREE.SpotLight) && Number.isFinite(object.userData.hd2dLightDecay) && object.userData.hd2dLightDecay >= 0) object.decay = object.userData.hd2dLightDecay; restPose[objectId(object)] = { position: object.position.toArray(), quaternion: object.quaternion.toArray(), scale: object.scale.toArray(), ...(object instanceof THREE.Mesh && object.morphTargetInfluences ? { morphTargetInfluences: [...object.morphTargetInfluences] } : {}) }; });
    root.updateMatrixWorld(true);
    return { root, clips: gltf.animations, restPose };
}

export async function writeEditorDocument(document: Hd2dDocument): Promise<Blob> {
    // Animation posing is an editing view, not a replacement for the saved bind/rest transforms.
    const { root: exportRoot, clips } = clonedScene(document);
    for (const id of document.poseEdits || []) { const object = findEditorObject(exportRoot, id), pose = document.restPose?.[id]; if (object && pose) applyObjectPose(object, pose); }
    for (const clip of clips) for (const track of clip.tracks) {
        const { object, path } = trackTarget(exportRoot, track.name), pose = object && document.restPose?.[objectId(object)]; if (!object || !pose) continue;
        if (path.propertyName === 'position' || path.propertyName === 'quaternion' || path.propertyName === 'scale') object[path.propertyName].fromArray(pose[path.propertyName]);
        else if (path.propertyName === 'morphTargetInfluences' && object instanceof THREE.Mesh && pose.morphTargetInfluences) object.morphTargetInfluences = [...pose.morphTargetInfluences];
    }
    exportRoot.updateMatrixWorld(true);
    prepareExportLights(exportRoot, clips);
    const data = await new GLTFExporter().parseAsync(exportRoot, { binary: true, animations: clips, onlyVisible: false, includeCustomExtensions: true });
    if (!(data instanceof ArrayBuffer)) throw new Error('GLB 导出失败。');
    if (data.byteLength > 128 * 1024 * 1024) throw new Error('编辑结果超过 128 MB，请拆分后保存。');
    return new Blob([data], { type: 'model/gltf-binary' });
}

/** Snapshots own geometry/materials. Texture images are immutable and shared until replaced. */
export function cloneEditorDocument(document: Hd2dDocument): Hd2dDocument {
    const { root, clips } = clonedScene(document), textures = new Map<THREE.Texture, THREE.Texture>();
    root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry = object.geometry.clone();
        object.material = Array.isArray(object.material) ? object.material.map(material => cloneEditorMaterial(material, textures)) : cloneEditorMaterial(object.material, textures);
    });
    return { root, clips, restPose: document.restPose ? structuredClone(document.restPose) : undefined, poseEdits: document.poseEdits ? [...document.poseEdits] : undefined };
}
/** Adds an independent animated duplicate beside its source; tracks and rest poses commit together. */
export function duplicateEditorObject(document: Hd2dDocument, object: THREE.Object3D): THREE.Object3D {
    const sourceNodes: THREE.Object3D[] = []; object.traverse(node => sourceNodes.push(node));
    const members = new Set(sourceNodes), all = editorObjects(document.root), parent = object.parent;
    if (!parent || object === document.root || !all.includes(object)) throw new Error('请复制当前模型中的对象，不能复制整个编辑根节点。');
    const skins = sourceNodes.filter((node): node is THREE.SkinnedMesh => node instanceof THREE.SkinnedMesh);
    if (skins.some(mesh => mesh.skeleton.bones.some(bone => !members.has(bone)))) throw new Error('请连同蒙皮网格和完整骨架一起复制，不能只复制引用外部骨骼的网格。');
    for (const node of sourceNodes) if (node instanceof THREE.Bone && !skins.some(mesh => mesh.skeleton.bones.includes(node)) && all.some(mesh => mesh instanceof THREE.SkinnedMesh && mesh.skeleton.bones.includes(node))) throw new Error('请连同关联的蒙皮网格一起复制骨架。');
    // Resolve before renaming: name-bound, UUID-bound and .bones[name] tracks all map to actual nodes.
    const additions = document.clips.map(clip => clip.tracks.flatMap(track => { const target = trackTarget(document.root, track.name); return target.object && members.has(target.object) ? [{ track, target: target.object, path: target.path }] : []; }));
    const { root: copy } = cloneEditorDocument({ root: object as THREE.Group, clips: [] }), copies: THREE.Object3D[] = []; copy.traverse(node => copies.push(node));
    const mapping = new Map(sourceNodes.map((node, index) => [node, copies[index]])), names = new Set([document.root.name, ...all.map(node => node.name)]), poses: Record<string, EditorPose> = {};
    for (const source of sourceNodes) if (source instanceof THREE.DirectionalLight || source instanceof THREE.SpotLight) (mapping.get(source) as THREE.DirectionalLight | THREE.SpotLight).target = mapping.get(source.target) || source.target;
    for (const source of sourceNodes) {
        const node = mapping.get(source)!, id = crypto.randomUUID(), stem = (source.name.replace(/[.\[\]:/\\\s]/g, '_') || '对象').slice(0, 80); node.userData.hd2dId = id;
        const baseName = `${stem}_副本_${id.slice(0, 8)}`; let name = baseName, suffix = 2; while (names.has(name)) name = `${baseName}_${suffix++}`; node.name = name; names.add(name);
        const original = document.restPose?.[objectId(source)]; poses[id] = original ? structuredClone(original) : { position: source.position.toArray(), quaternion: source.quaternion.toArray(), scale: source.scale.toArray(), ...(source instanceof THREE.Mesh && source.morphTargetInfluences ? { morphTargetInfluences: [...source.morphTargetInfluences] } : {}) };
    }
    const tracks = additions.map(entries => entries.map(({ track, target, path }) => {
        const copy = track.clone(), node = mapping.get(target)!;
        const owner = path.objectName && path.objectName !== 'bones' ? `.${path.objectName}${path.objectIndex !== undefined ? `[${path.objectIndex}]` : ''}` : '';
        copy.name = `${node.uuid}${owner}.${path.propertyName}${path.propertyIndex !== undefined ? `[${path.propertyIndex}]` : ''}`; return copy;
    }));
    parent.add(copy); document.restPose = { ...document.restPose, ...poses }; tracks.forEach((tracks, i) => document.clips[i].tracks.push(...tracks));
    if (document.poseEdits) document.poseEdits = [...document.poseEdits, ...sourceNodes.filter(node => document.poseEdits!.includes(objectId(node))).map(node => objectId(mapping.get(node)!))];
    return copy;
}
function prepareExportLights(root: THREE.Group, clips: THREE.AnimationClip[]) {
    const lights: THREE.Light[] = []; root.traverse(node => { if (node instanceof THREE.Light) lights.push(node); });
    const animated = clips.flatMap(clip => clip.tracks.map(track => trackTarget(root, track.name)));
    for (const light of lights) {
        if (light instanceof THREE.PointLight || light instanceof THREE.SpotLight) { if (!Number.isFinite(light.decay) || light.decay < 0) throw new Error('灯光衰减必须是非负有限数值。'); light.userData.hd2dLightDecay = light.decay; light.decay = 2; }
        if (!(light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight)) continue;
        if (animated.some(({ object, path }) => path.propertyName === 'position' && (object === light.target || object === light && path.objectName === 'target'))) throw new Error('灯光目标含位置动画，glTF 只记录灯光方向旋转，请先把目标动画转换为灯光旋转。');
        if (light.target.parent === light && light.target.position.equals(new THREE.Vector3(0, 0, -1))) { light.target.userData.hd2dLightTarget = true; continue; }
        const affected = new Set<THREE.Object3D>(); for (let node: THREE.Object3D | null = light; node; node = node.parent) affected.add(node); for (let node: THREE.Object3D | null = light.target; node; node = node.parent) affected.add(node);
        if (animated.some(({ object, path }) => object && affected.has(object) && ['position', 'quaternion', 'scale'].includes(path.propertyName))) throw new Error('树外灯光目标的动态方向不能无损转换，请使用灯光子节点 (0, 0, -1) 作为目标后再制作旋转动画。');
        light.updateWorldMatrix(true, false); light.target.updateWorldMatrix(true, false);
        const localDirection = light.target.getWorldPosition(new THREE.Vector3()).applyMatrix4(light.matrixWorld.clone().invert());
        if (localDirection.lengthSq() < 1e-16) throw new Error('灯光目标与灯光位置重合，无法保存照射方向。');
        // Keep the old transform and children on a carrier. Only the light gains the aiming rotation,
        // so nonuniform scales and children retain their original world transforms without decomposition.
        const parent = light.parent; if (!parent) throw new Error('灯光必须位于模型场景内。');
        const carrier = new THREE.Group(); carrier.name = `${light.name || '灯光'}_方向基座`; carrier.position.copy(light.position); carrier.quaternion.copy(light.quaternion); carrier.scale.copy(light.scale); carrier.matrix.copy(light.matrix); carrier.matrixAutoUpdate = light.matrixAutoUpdate; objectId(carrier);
        parent.add(carrier); for (const child of [...light.children]) carrier.add(child); carrier.add(light);
        light.position.set(0, 0, 0); light.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), localDirection.normalize()); light.scale.set(1, 1, 1); light.matrixAutoUpdate = true; light.updateMatrix();
        const target = new THREE.Object3D(); target.name = `${light.name || '灯光'}_朝向`; target.position.set(0, 0, -1); target.userData.hd2dLightTarget = true; objectId(target); light.add(target); light.target = target;
    }
    root.updateMatrixWorld(true);
}
export function disposeEditorDocument(document: Hd2dDocument, textures = false) {
    const disposed = new Set<THREE.Texture>();
    document.root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            if (textures) for (const value of Object.values(material)) if (value instanceof THREE.Texture && !disposed.has(value)) { value.dispose(); disposed.add(value); }
            material.dispose();
        }
    });
}
export function documentBytes(document: Hd2dDocument) {
    let bytes = 0; const images = new Set<unknown>();
    document.root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const attributes = [...Object.values(object.geometry.attributes), ...Object.values(object.geometry.morphAttributes).flat()] as (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[], buffers = new Set<ArrayBufferLike>();
        for (const attribute of attributes) { const array = 'isInterleavedBufferAttribute' in attribute ? attribute.data.array : attribute.array; if (!buffers.has(array.buffer)) { bytes += array.byteLength; buffers.add(array.buffer); } } bytes += object.geometry.index?.array.byteLength || 0;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) for (const value of Object.values(material)) if (value instanceof THREE.Texture) {
            for (const image of Array.isArray(value.image) ? value.image : [value.image]) if (image && !images.has(image)) {
                images.add(image); const width = image.naturalWidth || image.videoWidth || image.width || 0, height = image.naturalHeight || image.videoHeight || image.height || 0;
                if (Number.isFinite(width * height) && width > 0 && height > 0) bytes += Math.max(width * height * 4, image.data?.byteLength || 0);
            }
        }
    });
    for (const clip of document.clips) for (const track of clip.tracks) bytes += track.times.byteLength + track.values.byteLength;
    return bytes;
}
export function freshObjectIds(object: THREE.Object3D) { object.traverse(node => { node.userData.hd2dId = crypto.randomUUID(); node.name = `${node.name || '对象'}_${objectId(node).slice(0, 4)}`; }); }
export function renameEditorObject(document: Hd2dDocument, object: THREE.Object3D, name: string) {
    const next = name.trim(); if (!next || editorObjects(document.root).some(other => other !== object && other.name === next)) throw new Error('对象名称不能为空或重复。');
    if (/[.\[\]:/]/.test(next)) throw new Error('对象名称不能包含 . [ ] : /，以免影响动画轨道。');
    for (const clip of document.clips) for (const track of clip.tracks) {
        const { object: target, path } = trackTarget(document.root, track.name); if (target !== object) continue;
        if (path.objectName === 'bones' && path.objectIndex === object.name) track.name = track.name.replace(`.bones[${object.name}]`, `.bones[${next}]`);
        else if (path.nodeName === object.name && track.name.startsWith(`${object.name}.`)) track.name = next + track.name.slice(object.name.length);
    }
    object.name = next;
}
export function reparentEditorObject(root: THREE.Object3D, object: THREE.Object3D, parent: THREE.Object3D, clips: THREE.AnimationClip[] = []) {
    for (let node: THREE.Object3D | null = parent; node; node = node.parent) if (node === object) throw new Error('不能把对象放进它自身或子级。');
    const affected = new Set<THREE.Object3D>(); object.traverse(node => affected.add(node));
    if ([...affected].some(node => node instanceof THREE.Bone || node instanceof THREE.SkinnedMesh)) throw new Error('调整这个层级会改变骨骼绑定，请先复制为静态网格。');
    for (let node: THREE.Object3D | null = object.parent; node; node = node.parent) affected.add(node);
    for (let node: THREE.Object3D | null = parent; node; node = node.parent) affected.add(node);
    if (clips.some(clip => clip.tracks.some(track => { const target = trackTarget(root, track.name).object; return !!target && affected.has(target); }))) throw new Error('这个层级包含动画，直接改父级会改变关键帧轨迹，请先复制为静态网格。');
    root.updateMatrixWorld(true);
    const matrix = parent.matrixWorld.clone().invert().multiply(object.matrixWorld), position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3(); matrix.decompose(position, quaternion, scale);
    const rebuilt = new THREE.Matrix4().compose(position, quaternion, scale);
    if (matrix.elements.some((value, i) => Math.abs(value - rebuilt.elements[i]) > 1e-5)) throw new Error('这个父级变换会产生剪切，无法无损保存为 glTF 的位置/旋转/缩放，请先调整父级缩放。');
    parent.attach(object);
}
export function assertStaticMesh(mesh: THREE.Mesh, clips: THREE.AnimationClip[] = []) {
    const ancestors = new Set<string>(); for (let object: THREE.Object3D | null = mesh; object; object = object.parent) { ancestors.add(object.name); ancestors.add(object.uuid); }
    if (mesh instanceof THREE.SkinnedMesh || Object.keys(mesh.geometry.morphAttributes).length || clips.some(clip => clip.tracks.some(track => ancestors.has(THREE.PropertyBinding.parseTrackName(track.name).nodeName)))) throw new Error('该对象带骨骼、形态键或动画，请复制为静态网格后再更改拓扑。');
}
export function staticMeshCopy(mesh: THREE.Mesh) {
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry.clone(), count = geometry.getAttribute('position').count, position = new THREE.Float32BufferAttribute(count * 3, 3), vertex = new THREE.Vector3();
    if (mesh instanceof THREE.SkinnedMesh) { for (const bone of mesh.skeleton.bones) bone.updateWorldMatrix(true, false); mesh.skeleton.update(); }
    for (let i = 0; i < count; i++) { mesh.getVertexPosition(i, vertex); position.setXYZ(i, vertex.x, vertex.y, vertex.z); }
    geometry.setAttribute('position', position); geometry.morphAttributes = {}; geometry.deleteAttribute('skinIndex'); geometry.deleteAttribute('skinWeight'); geometry.deleteAttribute('tangent'); geometry.computeVertexNormals();
    bakeGeometryTransform(geometry, mesh.matrixWorld);
    const result = new THREE.Mesh(geometry, Array.isArray(mesh.material) ? mesh.material.map(m => m.clone()) : mesh.material.clone());
    result.name = `${mesh.name}_静态`; objectId(result); return result;
}
function bakeGeometryTransform(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
    for (const name of ['position', 'normal', 'tangent']) {
        const attribute = geometry.getAttribute(name); if (!attribute) continue;
        const values = new Float32Array(attribute.count * attribute.itemSize); for (let i = 0; i < attribute.count; i++) for (let j = 0; j < attribute.itemSize; j++) values[i * attribute.itemSize + j] = attribute.getComponent(i, j);
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, attribute.itemSize));
    }
    geometry.applyMatrix4(matrix);
    if (matrix.determinant() < 0) {
        if (geometry.index) for (let i = 0; i < geometry.index.count; i += 3) { const b = geometry.index.getX(i + 1); geometry.index.setX(i + 1, geometry.index.getX(i + 2)); geometry.index.setX(i + 2, b); }
        else for (const attribute of Object.values(geometry.attributes)) for (let i = 0; i < attribute.count; i += 3) for (let j = 0; j < attribute.itemSize; j++) { const b = attribute.getComponent(i + 1, j); attribute.setComponent(i + 1, j, attribute.getComponent(i + 2, j)); attribute.setComponent(i + 2, j, b); }
        const tangent = geometry.getAttribute('tangent'); if (tangent) for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i));
    }
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
}
function matchGeometryAttributes(geometries: THREE.BufferGeometry[]) {
    for (const geometry of geometries) {
        if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
        if (!geometry.hasAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(geometry.getAttribute('position').count * 2, 2));
    }
    const names = [...new Set(geometries.flatMap(geometry => Object.keys(geometry.attributes)))];
    for (const name of names) {
        const example = geometries.find(geometry => geometry.hasAttribute(name))!.getAttribute(name), standard = /^(position|normal|tangent|uv\d*|color)$/.test(name);
        for (const geometry of geometries) {
            let attribute = geometry.getAttribute(name);
            if (!attribute && name === 'tangent') { const wasIndexed = !!geometry.index; if (!wasIndexed) geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i)); geometry.computeTangents(); if (!wasIndexed) geometry.setIndex(null); attribute = geometry.getAttribute(name); }
            if (attribute && attribute.itemSize !== example.itemSize) throw new Error(`属性 ${name} 的维度不同，无法无损合并。`);
            if (standard) {
                const count = geometry.getAttribute('position').count, values = new Float32Array(count * example.itemSize);
                for (let i = 0; i < count; i++) for (let j = 0; j < example.itemSize; j++) values[i * example.itemSize + j] = attribute ? attribute.getComponent(i, j) : name === 'color' ? 1 : 0;
                geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, example.itemSize));
            } else {
                // Feature IDs and other integer application attributes must not be rounded to floats.
                if (!attribute || attribute.normalized !== example.normalized || attribute.array.constructor !== example.array.constructor) throw new Error(`自定义属性 ${name} 不一致，无法无损合并。`);
                if ('isInterleavedBufferAttribute' in attribute) { const ArrayType = attribute.array.constructor as new (size: number) => typeof attribute.array, result = new THREE.BufferAttribute(new ArrayType(attribute.count * attribute.itemSize), attribute.itemSize, attribute.normalized); for (let i = 0; i < attribute.count; i++) for (let j = 0; j < attribute.itemSize; j++) result.setComponent(i, j, attribute.getComponent(i, j)); geometry.setAttribute(name, result); }
            }
        }
    }
    return names;
}
export function mergeEditorMeshes(meshes: THREE.Mesh[], root: THREE.Object3D) {
    if (meshes.length < 2) throw new Error('至少选择两个网格。');
    root.updateMatrixWorld(true); const inverse = root.matrixWorld.clone().invert(), materials: THREE.Material[] = [], parts: THREE.BufferGeometry[] = [], geometries: THREE.BufferGeometry[] = [];
    try {
        for (const mesh of meshes) { assertStaticMesh(mesh); const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone(); geometries.push(geometry); bakeGeometryTransform(geometry, inverse.clone().multiply(mesh.matrixWorld)); }
        matchGeometryAttributes(geometries);
        for (let i = 0; i < meshes.length; i++) {
            const geometry = geometries[i], mesh = meshes[i], list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const groups = Array.isArray(mesh.material) && geometry.groups.length ? geometry.groups : [{ start: 0, count: geometry.getAttribute('position').count, materialIndex: 0 }];
            for (const group of groups) {
                const part = new THREE.BufferGeometry();
                for (const [name, attr] of Object.entries(geometry.attributes)) { const ArrayType = attr.array.constructor as new (size: number) => typeof attr.array, attribute = new THREE.BufferAttribute(new ArrayType(group.count * attr.itemSize), attr.itemSize, attr.normalized); for (let i = 0; i < group.count; i++) for (let j = 0; j < attr.itemSize; j++) attribute.setComponent(i, j, attr.getComponent(group.start + i, j)); part.setAttribute(name, attribute); }
                parts.push(part); materials.push(cloneEditorMaterial(list[group.materialIndex || 0] || list[0]));
            }
        }
        const merged = mergeGeometries(parts, true); if (!merged) throw new Error('这些网格属性无法合并。');
        const result = new THREE.Mesh(merged, materials); result.name = '合并对象'; objectId(result); return result;
    } catch (error) { for (const material of materials) material.dispose(); throw error; }
    finally { for (const geometry of [...geometries, ...parts]) geometry.dispose(); }
}
function stitchBooleanEdges(geometry: THREE.BufferGeometry, report: ReturnType<typeof analyzeHd2dGeometry>) {
    // Only repair small sets of collinear T-junctions; other invalid output is still rejected.
    if (!report.boundaryEdges.length || report.boundaryEdges.length > 256 || report.nonManifoldEdges.length || report.inconsistentEdges.length || report.degenerateFaces.length) return geometry;
    const position = geometry.getAttribute('position'), tolerance = Math.max(report.diagonal * 1e-7, 1e-10), vertices = [...new Set(report.boundaryEdges.flat())];
    const point = (id: number) => new THREE.Vector3().fromBufferAttribute(position, id), splits = new Map<string, { id: number; t: number }[]>(), extras: { from: number; to: number; t: number; point: number }[] = [];
    const key = (a: number, b: number) => `${a}:${b}`;
    for (const [from, to] of report.boundaryEdges) {
        const start = point(from), delta = point(to).sub(start), lengthSq = delta.lengthSq(), matches: { id: number; t: number }[] = [];
        for (const id of vertices) {
            const candidate = point(id), t = candidate.clone().sub(start).dot(delta) / lengthSq;
            if (t <= 0 || t >= 1 || candidate.distanceToSquared(start) <= tolerance ** 2 || candidate.distanceToSquared(point(to)) <= tolerance ** 2 || candidate.distanceToSquared(start.clone().addScaledVector(delta, t)) > tolerance ** 2 || matches.some(match => Math.abs(match.t - t) * Math.sqrt(lengthSq) <= tolerance)) continue;
            const index = position.count + extras.length; extras.push({ from, to, t, point: id }); matches.push({ id: index, t });
        }
        if (matches.length) splits.set(key(from, to), matches.sort((a, b) => a.t - b.t));
    }
    if (!extras.length) return geometry;
    const result = new THREE.BufferGeometry(), indices: number[] = [];
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
        const values = new Float32Array((attribute.count + extras.length) * attribute.itemSize);
        for (let i = 0; i < attribute.count; i++) for (let j = 0; j < attribute.itemSize; j++) values[i * attribute.itemSize + j] = attribute.getComponent(i, j);
        extras.forEach((extra, i) => { for (let j = 0; j < attribute.itemSize; j++) values[(attribute.count + i) * attribute.itemSize + j] = name === 'position' ? attribute.getComponent(extra.point, j) : THREE.MathUtils.lerp(attribute.getComponent(extra.from, j), attribute.getComponent(extra.to, j), extra.t); });
        result.setAttribute(name, new THREE.Float32BufferAttribute(values, attribute.itemSize));
    }
    const count = geometry.index?.count ?? position.count;
    for (let offset = 0; offset < count; offset += 3) {
        const face = [0, 1, 2].map(corner => geometry.index?.getX(offset + corner) ?? offset + corner); let triangles = [face];
        for (let edge = 0; edge < 3; edge++) {
            const from = face[edge], to = face[(edge + 1) % 3], matches = splits.get(key(from, to)); if (!matches) continue;
            triangles = triangles.flatMap(triangle => { const start = triangle.indexOf(from); if (start < 0 || triangle[(start + 1) % 3] !== to) return [triangle]; const opposite = triangle[(start + 2) % 3], chain = [from, ...matches.map(match => match.id), to]; return chain.slice(1).map((next, i) => [chain[i], next, opposite]); });
        }
        const group = geometry.groups.find(group => offset >= group.start && offset < group.start + group.count), start = indices.length;
        triangles.forEach(triangle => indices.push(...triangle));
        const material = group?.materialIndex ?? 0, previous = result.groups[result.groups.length - 1];
        if (previous?.materialIndex === material) previous.count += indices.length - start;
        else result.addGroup(start, indices.length - start, material);
    }
    result.setIndex(indices); result.computeBoundingBox(); result.computeBoundingSphere(); geometry.dispose(); return result;
}
export async function booleanEditorMeshes(a: THREE.Mesh, b: THREE.Mesh, operation: 'union' | 'subtract' | 'intersect') {
    assertStaticMesh(a); assertStaticMesh(b);
    const triangles = [a, b].reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3, 0);
    if (triangles > 200_000) throw new Error('布尔运算合计最多 20 万三角面，请先减面或拆分模型。');
    for (const mesh of [a, b]) {
        if (Object.keys(mesh.geometry.attributes).some(name => !/^(position|normal|tangent|uv\d*|color)$/.test(name))) throw new Error('布尔运算不能插值模型的自定义属性，请先使用不含这些属性的静态副本。');
        if (analyzeHd2dGeometry(mesh.geometry).volume === null) throw new Error('布尔运算需要闭合且法线一致的实体，请先修复开放边界、非流形边或翻转面。');
    }
    const brush = (mesh: THREE.Mesh) => { mesh.updateWorldMatrix(true, false); const geometry = mesh.geometry.clone(); bakeGeometryTransform(geometry, mesh.matrixWorld); return new Brush(geometry, mesh.material); };
    const left = brush(a), right = brush(b), evaluator = new Evaluator(); evaluator.useGroups = true; (evaluator as Evaluator & { useCDTClipping: boolean }).useCDTClipping = true;
    try {
        evaluator.attributes = matchGeometryAttributes([left.geometry, right.geometry]);
        const result = evaluator.evaluate(left, right, operation === 'union' ? ADDITION : operation === 'subtract' ? SUBTRACTION : INTERSECTION);
        if (!result.geometry.getAttribute('position')?.count) { result.geometry.dispose(); throw new Error('布尔结果为空，请检查对象是否相交。'); }
        let report = analyzeHd2dGeometry(result.geometry);
        if (report.volume === null) { const original = result.geometry; result.geometry = stitchBooleanEdges(original, report); if (result.geometry !== original) report = analyzeHd2dGeometry(result.geometry); }
        if (report.volume === null) { result.geometry.dispose(); throw new Error('这次布尔结果产生开放边或无效拓扑，已保留原模型；请调整交叠位置或先修复网格后重试。'); }
        const material = Array.isArray(result.material) ? result.material.map(value => cloneEditorMaterial(value)) : cloneEditorMaterial(result.material), mesh = new THREE.Mesh(result.geometry, material); mesh.name = '布尔结果'; objectId(mesh); return mesh;
    }
    finally { left.geometry.dispose(); right.geometry.dispose(); }
}

export function setEditorKeyframe(clip: THREE.AnimationClip, object: THREE.Object3D, time: number, property: 'position' | 'quaternion' | 'scale' | 'morphTargetInfluences') {
    if (!Number.isFinite(time) || time < 0 || time > 86400) throw new Error('关键帧时间无效。');
    const value = property === 'morphTargetInfluences' ? [...((object as THREE.Mesh).morphTargetInfluences || [])] : object[property].toArray();
    if (!value.length) throw new Error('当前对象没有形态键。');
    const matches = clip.tracks.filter(track => { const target = trackTarget(rootOf(object), track.name); return target.object === object && target.path.propertyName === property; });
    if (matches.length > 1 || matches[0] && THREE.PropertyBinding.parseTrackName(matches[0].name).propertyIndex !== undefined) throw new Error('该属性分散在多个通道，请先使用独立的新剪辑。');
    const existing = matches[0], name = existing?.name || `${object.name || object.uuid}.${property}`;
    if (existing && (existing as unknown as { createInterpolant: { isInterpolantFactoryMethodGLTFCubicSpline?: boolean } }).createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline) throw new Error('该轨道含三次样条切线，请在新剪辑中插帧以保留原动画。');
    if (existing && existing.getValueSize() !== value.length) throw new Error('动画轨道维度不匹配。');
    if (existing && existing.getInterpolation() === THREE.InterpolateSmooth && property === 'quaternion') throw new Error('该旋转轨道使用特殊插值，请先创建新剪辑。');
    const frames = new Map<number, number[]>();
    if (existing) for (let i = 0; i < existing.times.length; i++) frames.set(existing.times[i], Array.from(existing.values.slice(i * value.length, (i + 1) * value.length)));
    const nearby = [...frames.keys()].find(key => Math.abs(key - time) < 1e-5); if (nearby !== undefined) frames.delete(nearby); frames.set(time, value);
    const times = [...frames.keys()].sort((a, b) => a - b), values = times.flatMap(t => frames.get(t)!);
    const track = property === 'quaternion' ? new THREE.QuaternionKeyframeTrack(name, times, values) : property === 'morphTargetInfluences' ? new THREE.NumberKeyframeTrack(name, times, values) : new THREE.VectorKeyframeTrack(name, times, values);
    if (existing) { track.setInterpolation(existing.getInterpolation()); clip.tracks.splice(clip.tracks.indexOf(existing), 1, track); } else clip.tracks.push(track);
    clip.resetDuration();
}
export function deleteEditorKeyframe(clip: THREE.AnimationClip, object: THREE.Object3D, time: number) {
    if (!Number.isFinite(time) || time < 0) throw new Error('关键帧时间无效。');
    for (const track of [...clip.tracks]) {
        if (trackTarget(rootOf(object), track.name).object !== object) continue;
        const size = track.getValueSize(), indices = Array.from(track.times.keys()).filter(i => Math.abs(track.times[i] - time) > 1e-4);
        if (!indices.length) clip.tracks.splice(clip.tracks.indexOf(track), 1);
        else { track.times = new Float32Array(indices.map(i => track.times[i])); track.values = new Float32Array(indices.flatMap(i => Array.from(track.values.slice(i * size, (i + 1) * size)))); }
    }
    clip.resetDuration();
}
