import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Document, WebIO } from '@gltf-transform/core';
import { assertStaticMesh, booleanEditorMeshes, cloneEditorDocument, deleteEditorKeyframe, documentBytes, duplicateEditorObject, ensureEditorTransformTarget, findEditorObject, mergeEditorMeshes, objectId, readEditorDocument, readEditorTransformPose, readEditorTransformTarget, renameEditorObject, reparentEditorObject, setEditorKeyframe, setEditorObjectPose, setEditorObjectTransform, staticMeshCopy, writeEditorDocument, type Hd2dDocument } from './hd2dEditorCore';
import { analyzeHd2dGeometry, editHd2dGeometry } from './hd2dMesh';

beforeEach(() => {
    vi.stubGlobal('FileReader', class {
        result: ArrayBuffer | string | null = null;
        onload: (() => void) | null = null; onloadend: (() => void) | null = null; onerror: (() => void) | null = null;
        readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = result; this.onload?.(); this.onloadend?.(); }, () => this.onerror?.()); }
        readAsDataURL(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = `data:${blob.type};base64,${Buffer.from(result).toString('base64')}`; this.onload?.(); this.onloadend?.(); }, () => this.onerror?.()); }
    });
});
afterEach(() => vi.unstubAllGlobals());
const cube = (name = 'Cube') => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); mesh.name = name; objectId(mesh); return mesh; };
const model = (...children: THREE.Object3D[]): Hd2dDocument => { const root = new THREE.Group(); root.name = 'Scene'; root.add(...children); return { root, clips: [] }; };
const matrixError = (a: THREE.Matrix4, b: THREE.Matrix4) => Math.max(...a.elements.map((value, i) => Math.abs(value - b.elements[i])));
const volume = (geometry: THREE.BufferGeometry) => {
    const position = geometry.getAttribute('position'), count = geometry.index?.count ?? position.count; let sum = 0;
    for (let i = 0; i < count; i += 3) { const [a, b, c] = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(position, geometry.index?.getX(i + j) ?? i + j)); sum += a.dot(b.cross(c)) / 6; }
    return Math.abs(sum);
};
function riggedModel() {
    const geometry = new THREE.BoxGeometry(), count = geometry.getAttribute('position').count;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
    geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => i % 3 === 1 ? .25 : 0), 3)]; geometry.morphTargetsRelative = true;
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial()), hip = new THREE.Bone(), hand = new THREE.Bone(); mesh.name = 'Body'; hip.name = 'Hip'; hand.name = 'Hand'; hand.position.y = 1; hip.add(hand); mesh.add(hip);
    const document = model(mesh); document.root.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton([hip, hand])); objectId(mesh); objectId(hip); objectId(hand);
    document.clips = [new THREE.AnimationClip('Walk', 2, [new THREE.VectorKeyframeTrack('Hand.position', [0, 2], [0, 1, 0, 0, 3, 0]), new THREE.NumberKeyframeTrack('Body.morphTargetInfluences', [0, 2], [0, 1])])];
    return { document, mesh, hip, hand };
}
function externalRig() {
    const result = riggedModel(), { document, mesh, hip } = result; document.root.attach(hip);
    const coat = new THREE.SkinnedMesh(mesh.geometry.clone(), new THREE.MeshStandardMaterial()); coat.name = 'Coat'; objectId(coat); document.root.add(coat); document.root.updateMatrixWorld(true); coat.bind(new THREE.Skeleton(mesh.skeleton.bones, mesh.skeleton.boneInverses.map(matrix => matrix.clone())), mesh.bindMatrix.clone());
    const unrelated = cube('Unrelated'); unrelated.position.x = 20; document.root.add(unrelated); return { ...result, coat, unrelated };
}
function worldSkinVertex(mesh: THREE.SkinnedMesh, index = 0) { mesh.updateWorldMatrix(true, false); for (const bone of mesh.skeleton.bones) bone.updateWorldMatrix(true, false); mesh.skeleton.update(); return mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld); }

describe('HD2D authored transforms and temporary animation poses', () => {
    it.each([
        { position: [3, -2, 5], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] },
        { position: [0, 0, 0], quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(.3, .7, -.2)).toArray(), scale: [1, 1, 1] },
        { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [2, .5, 1.5] },
    ])('transforms visible vertices of an external shared skeleton and keeps unrelated objects still: %j', async pose => {
        const { document, mesh, hip, hand, coat, unrelated } = externalRig(); document.root.updateMatrixWorld(true);
        const before = worldSkinVertex(mesh), beforeCoat = worldSkinVertex(coat), unrelatedBefore = unrelated.matrixWorld.clone(), bindings = mesh.skeleton.boneInverses.map(matrix => matrix.clone()), tracks = document.clips[0].tracks.map(track => track.values.slice()), children = [...document.root.children];
        expect(readEditorTransformTarget(document, mesh)).toBeNull(); expect(readEditorTransformPose(document, mesh).position).toEqual([0, 0, 0]); expect(document.root.children).toEqual(children);
        const target = setEditorObjectTransform(document, mesh, pose), matrix = new THREE.Matrix4().compose(new THREE.Vector3().fromArray(pose.position), new THREE.Quaternion().fromArray(pose.quaternion), new THREE.Vector3().fromArray(pose.scale));
        expect(mesh.parent).toBe(target); expect(hip.parent).toBe(target); expect(coat.parent).toBe(target); expect(unrelated.parent).toBe(document.root);
        expect(worldSkinVertex(mesh).distanceTo(before.clone().applyMatrix4(matrix))).toBeLessThan(1e-6); expect(worldSkinVertex(coat).distanceTo(beforeCoat.clone().applyMatrix4(matrix))).toBeLessThan(1e-6); expect(matrixError(unrelated.matrixWorld, unrelatedBefore)).toBeLessThan(1e-6);
        expect(ensureEditorTransformTarget(document, hand)).toBe(target); expect(ensureEditorTransformTarget(document, coat)).toBe(target); expect(ensureEditorTransformTarget(document, target)).toBe(target); expect(readEditorTransformPose(document, mesh).position).toEqual(pose.position); expect(new THREE.Quaternion().fromArray(readEditorTransformPose(document, mesh).quaternion).angleTo(new THREE.Quaternion().fromArray(pose.quaternion))).toBeLessThan(1e-6);
        bindings.forEach((binding, index) => expect(matrixError(binding, mesh.skeleton.boneInverses[index])).toBe(0)); document.clips[0].tracks.forEach((track, index) => expect(track.values).toEqual(tracks[index]));
        const restored = await readEditorDocument(await writeEditorDocument(document)), restoredMesh = findEditorObject(restored.root, objectId(mesh)) as THREE.SkinnedMesh, restoredTarget = readEditorTransformTarget(restored, restoredMesh)!;
        expect(restoredTarget.userData.hd2dAuthorTransform).toBe(true); expect(worldSkinVertex(restoredMesh).distanceTo(before.clone().applyMatrix4(matrix))).toBeLessThan(1e-5); expect(readEditorTransformPose(restored, restoredMesh).position).toEqual(pose.position);
        const snapshot = cloneEditorDocument(document), snapshotMesh = findEditorObject(snapshot.root, objectId(mesh)) as THREE.SkinnedMesh; setEditorObjectTransform(snapshot, snapshotMesh, { position: [9, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] }); expect(worldSkinVertex(mesh).distanceTo(before.clone().applyMatrix4(matrix))).toBeLessThan(1e-6);
    });
    it('keeps a character author offset throughout animated playback and a second GLB save/reopen', async () => {
        const source = externalRig(), document = await readEditorDocument(await writeEditorDocument(source.document)), mesh = findEditorObject(document.root, objectId(source.mesh)) as THREE.SkinnedMesh;
        const baseline = cloneEditorDocument(document), baseMesh = findEditorObject(baseline.root, objectId(mesh)) as THREE.SkinnedMesh, baseMixer = new THREE.AnimationMixer(baseline.root); baseMixer.clipAction(baseline.clips[0]).play(); baseMixer.setTime(1); const animatedBefore = worldSkinVertex(baseMesh);
        const pose = { position: [4, 2, -3], quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .8).toArray(), scale: [1.5, 1.5, 1.5] }, target = setEditorObjectTransform(document, mesh, pose), matrix = target.matrix.clone();
        const reopened = await readEditorDocument(await writeEditorDocument(document)), second = await readEditorDocument(await writeEditorDocument(reopened)), nextMesh = findEditorObject(second.root, objectId(mesh)) as THREE.SkinnedMesh, mixer = new THREE.AnimationMixer(second.root); mixer.clipAction(second.clips[0]).play(); mixer.setTime(1);
        expect(worldSkinVertex(nextMesh).distanceTo(animatedBefore.applyMatrix4(matrix))).toBeLessThan(1e-5); expect(editorCarrierCount(second.root)).toBe(1);
    });
    it('keeps original position tracks and rest transforms while authoring an animated object offset', async () => {
        const mesh = cube(), source = model(mesh); mesh.position.set(2, 0, 0); source.clips = [new THREE.AnimationClip('Move', 2, [new THREE.VectorKeyframeTrack(`${mesh.uuid}.position`, [0, 2], [2, 0, 0, 6, 0, 0])])];
        const document = await readEditorDocument(await writeEditorDocument(source)), object = findEditorObject(document.root, objectId(mesh))!, values = document.clips[0].tracks[0].values.slice();
        const target = setEditorObjectTransform(document, object, { position: [10, 0, 0], quaternion: [0, 0, 0, 1], scale: [2, 2, 2] }); expect(target).not.toBe(object); expect(object.position.x).toBe(2); expect(document.restPose![objectId(object)].position[0]).toBe(2);
        const restored = await readEditorDocument(await writeEditorDocument(document)), animated = findEditorObject(restored.root, objectId(object))!, mixer = new THREE.AnimationMixer(restored.root); expect(animated.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(14); mixer.clipAction(restored.clips[0]).play(); mixer.setTime(1); expect(animated.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(18); expect(document.clips[0].tracks[0].values).toEqual(values);
    });
    it('saves authored static transforms, but temporary unkeyed poses never replace the saved base transform', async () => {
        const mesh = cube(), document = model(mesh), initial = { position: [3, 1, 2], quaternion: [0, 0, 0, 1], scale: [2, 2, 2] };
        expect(setEditorObjectTransform(document, mesh, initial)).toBe(mesh); expect(readEditorTransformTarget(document, mesh)).toBe(mesh);
        setEditorObjectPose(document, mesh, { ...initial, position: [8, 4, 1] }); expect(mesh.position.x).toBe(8); expect(readEditorTransformPose(document, mesh).position).toEqual(initial.position); expect(mesh.position.x).toBe(8);
        const snapshot = cloneEditorDocument(document); expect(snapshot.poseEdits).toEqual(document.poseEdits); expect(snapshot.poseEdits).not.toBe(document.poseEdits); expect(ensureEditorTransformTarget(snapshot, findEditorObject(snapshot.root, objectId(mesh))!).position.toArray()).toEqual(initial.position);
        const restored = await readEditorDocument(await writeEditorDocument(document)); expect(findEditorObject(restored.root, objectId(mesh))!.position.toArray()).toEqual(initial.position); expect(mesh.position.x).toBe(8);
        const clip = new THREE.AnimationClip('Pose', 2, []); document.clips.push(clip); setEditorKeyframe(clip, mesh, 1, 'position'); const keyed = await readEditorDocument(await writeEditorDocument(document)), keyedObject = findEditorObject(keyed.root, objectId(mesh))!, mixer = new THREE.AnimationMixer(keyed.root); expect(keyedObject.position.toArray()).toEqual(initial.position); mixer.clipAction(keyed.clips[0]).play(); mixer.setTime(1); expect(keyedObject.position.toArray()).toEqual([8, 4, 1]);
    });
    it('rejects incomplete rigs and invalid poses before creating a carrier', () => {
        const { document, mesh, hip } = externalRig(); const children = [...document.root.children]; expect(() => setEditorObjectTransform(document, mesh, { position: [1, 2, 3], quaternion: [0, 0, 0, 1], scale: [0, 1, 1] })).toThrow('缩放'); expect(document.root.children).toEqual(children);
        document.root.remove(hip); const remaining = [...document.root.children]; expect(() => ensureEditorTransformTarget(document, mesh)).toThrow('骨骼引用不完整'); expect(document.root.children).toEqual(remaining);
    });
});
function editorCarrierCount(root: THREE.Object3D) { let count = 0; root.traverse(node => { if (node.userData.hd2dAuthorTransform === true) count++; }); return count; }

describe('HD2D editor snapshots and object transforms', () => {
    it('includes decoded texture memory in undo budgets while counting shared images once per snapshot', () => {
        const a = cube('A'), b = cube('B'), document = model(a, b), image = { width: 4096, height: 4096 } as TexImageSource, baseline = documentBytes(document); (a.material as THREE.MeshStandardMaterial).map = new THREE.Texture(image); (b.material as THREE.MeshStandardMaterial).normalMap = new THREE.Texture(image);
        expect(documentBytes(document) - baseline).toBe(4096 * 4096 * 4); (b.material as THREE.MeshStandardMaterial).roughnessMap = new THREE.Texture({ width: 4096, height: 4096 } as TexImageSource); expect(documentBytes(document)).toBeGreaterThan(128 * 1024 * 1024);
    });
    it('duplicates an animated parent subtree with new identities, UUID bindings and independent resources', async () => {
        const group = new THREE.Group(), child = cube('Child'), other = cube('Other'), document = model(group, other); group.name = 'Animated/Group'; objectId(group); group.add(child); const texture = new THREE.Texture({ width: 1, height: 1 } as TexImageSource); (child.material as THREE.MeshStandardMaterial).map = texture;
        document.clips = [new THREE.AnimationClip('Move', 2, [new THREE.VectorKeyframeTrack(`${group.uuid}.position`, [0, 2], [0, 0, 0, 2, 0, 0]), new THREE.VectorKeyframeTrack('Child.scale', [0, 2], [1, 1, 1, 3, 3, 3]), new THREE.VectorKeyframeTrack('Other.position', [0, 2], [0, 0, 0, 0, 2, 0])])];
        document.restPose = { [objectId(group)]: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] }, [objectId(child)]: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] } };
        const copy = duplicateEditorObject(document, group), copyChild = copy.children[0] as THREE.Mesh;
        expect(copy.parent).toBe(document.root); expect(objectId(copy)).not.toBe(objectId(group)); expect(objectId(copyChild)).not.toBe(objectId(child)); expect(copy.name).not.toMatch(/[.\[\]:/\\\s]/); expect(copyChild.name).not.toBe(child.name); expect(document.clips[0].tracks).toHaveLength(5);
        const mixer = new THREE.AnimationMixer(document.root); mixer.clipAction(document.clips[0]).play(); mixer.setTime(1); expect(copy.position.x).toBe(1); expect(group.position.x).toBe(1); expect(copyChild.scale.x).toBe(2); expect(child.scale.x).toBe(2); mixer.stopAllAction();
        copyChild.geometry.getAttribute('position').setX(0, 8); (copyChild.material as THREE.MeshStandardMaterial).map!.offset.x = .8; document.restPose[objectId(copyChild)].scale[0] = 7;
        expect(child.geometry.getAttribute('position').getX(0)).not.toBe(8); expect(texture.offset.x).toBe(0); expect(document.restPose[objectId(child)].scale[0]).toBe(1); expect((copyChild.material as THREE.MeshStandardMaterial).map!.image).toBe(texture.image);
        const before = document.clips[0].tracks[0].values[3]; document.clips[0].tracks[3].values[3] = 9; expect(document.clips[0].tracks[0].values[3]).toBe(before);
    });
    it('duplicates a complete rig with independent skeleton bindings, tracks, morph rests and GLB playback', async () => {
        const { document, mesh, hand } = riggedModel(); document.clips[0].tracks.push(new THREE.QuaternionKeyframeTrack('Body.bones[Hand].quaternion', [0, 2], [0, 0, 0, 1, 0, 0, 1, 0]));
        document.restPose = { [objectId(mesh)]: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], morphTargetInfluences: [0] }, [objectId(hand)]: { position: [0, 1, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] } };
        const copy = duplicateEditorObject(document, mesh) as THREE.SkinnedMesh, copyHand = copy.skeleton.bones[1]; expect(copy.skeleton.bones[0].parent).toBe(copy); expect(copyHand).not.toBe(hand); expect(copy.skeleton.boneInverses[0]).not.toBe(mesh.skeleton.boneInverses[0]); expect(document.clips[0].tracks).toHaveLength(6);
        expect(document.restPose[objectId(copy)].morphTargetInfluences).toEqual([0]); expect(document.restPose[objectId(copyHand)].position).toEqual([0, 1, 0]);
        const restored = await readEditorDocument(await writeEditorDocument(document)), restoredCopy = findEditorObject(restored.root, objectId(copy)) as THREE.SkinnedMesh, restoredHand = findEditorObject(restored.root, objectId(copyHand))!, mixer = new THREE.AnimationMixer(restored.root); mixer.clipAction(restored.clips[0]).play(); mixer.setTime(1);
        expect(restoredHand.position.y).toBeCloseTo(2); expect(restoredCopy.morphTargetInfluences![0]).toBeCloseTo(.5); expect(restoredHand.quaternion.z).toBeCloseTo(Math.SQRT1_2);
    });
    it('rejects an incomplete rig before changing hierarchy, animation tracks or rest poses', () => {
        const { document, mesh, hip } = riggedModel(); document.root.attach(hip); document.root.updateMatrixWorld(true); const children = [...document.root.children], tracks = [...document.clips[0].tracks];
        expect(() => duplicateEditorObject(document, mesh)).toThrow('完整骨架'); expect(() => duplicateEditorObject(document, hip)).toThrow('蒙皮网格'); expect(document.root.children).toEqual(children); expect(document.clips[0].tracks).toEqual(tracks); expect(document.restPose).toBeUndefined();
    });
    it('owns geometry, materials, morph weights and animation arrays independently for undo', () => {
        const { document, mesh, hand } = riggedModel(), snapshot = cloneEditorDocument(document), next = findEditorObject(snapshot.root, objectId(mesh)) as THREE.SkinnedMesh;
        expect(next.skeleton.bones[1]).not.toBe(hand); expect(next.skeleton.bones[1].parent).toBe(next.skeleton.bones[0]);
        next.geometry.getAttribute('position').setX(0, 123); (next.material as THREE.MeshStandardMaterial).color.set('red'); next.morphTargetInfluences![0] = .6; next.skeleton.bones[1].position.y = 9; snapshot.clips[0].tracks[0].values[1] = 30;
        expect(mesh.geometry.getAttribute('position').getX(0)).not.toBe(123); expect((mesh.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff); expect(mesh.morphTargetInfluences![0]).toBe(0); expect(hand.position.y).toBe(1); expect(document.clips[0].tracks[0].values[1]).toBe(1);
        next.skeleton.boneInverses[0].elements[0] = 99; expect(mesh.skeleton.boneInverses[0].elements[0]).toBe(1);
    });
    it('clones texture transform state while sharing immutable image content', () => {
        const mesh = cube(), texture = new THREE.Texture({ width: 1, height: 1 } as TexImageSource); (mesh.material as THREE.MeshStandardMaterial).map = texture;
        const snapshot = cloneEditorDocument(model(mesh)), next = findEditorObject(snapshot.root, objectId(mesh)) as THREE.Mesh, copied = (next.material as THREE.MeshStandardMaterial).map!; copied.offset.x = .7;
        expect(copied.image).toBe(texture.image); expect(texture.offset.x).toBe(0);
    });
    it('keeps UUID-targeted animation tracks bound to the cloned nodes', () => {
        const mesh = cube(), document = model(mesh); document.clips = [new THREE.AnimationClip('Move', 2, [new THREE.VectorKeyframeTrack(`${mesh.uuid}.position`, [0, 2], [0, 0, 0, 2, 0, 0])])];
        const snapshot = cloneEditorDocument(document), cloned = findEditorObject(snapshot.root, objectId(mesh))!, mixer = new THREE.AnimationMixer(snapshot.root);
        mixer.clipAction(snapshot.clips[0]).play(); mixer.setTime(1); expect(cloned.position.x).toBeCloseTo(1); expect(mesh.position.x).toBe(0);
    });
    it('reparents uniformly scaled objects without changing the world matrix and rejects cycles', () => {
        const a = new THREE.Group(), b = new THREE.Group(), child = cube(), document = model(a, b); a.position.set(4, 2, -3); a.rotation.y = .3; a.scale.setScalar(2); b.position.set(-2, 3, 1); b.rotation.x = -.5; b.scale.setScalar(.7); child.position.set(.4, 1, .8); a.add(child); document.root.updateMatrixWorld(true);
        const before = child.matrixWorld.clone(); reparentEditorObject(document.root, child, b); document.root.updateMatrixWorld(true); expect(matrixError(child.matrixWorld, before)).toBeLessThan(1e-6); expect(() => reparentEditorObject(document.root, b, child)).toThrow();
    });
    it('preserves sheared world transforms during reparenting or rejects before moving the object', () => {
        const a = new THREE.Group(), b = new THREE.Group(), child = cube(), document = model(a, b); a.scale.set(2, 1, .5); child.rotation.set(.4, .6, .2); b.scale.set(1, 3, 1); b.rotation.y = .5; a.add(child); document.root.updateMatrixWorld(true);
        const before = child.matrixWorld.clone(), previousParent = child.parent;
        try { reparentEditorObject(document.root, child, b); } catch { expect(child.parent).toBe(previousParent); }
        document.root.updateMatrixWorld(true); expect(matrixError(child.matrixWorld, before)).toBeLessThan(1e-6);
    });
    it('rejects reparenting animated or rigged branches before breaking their local animation space', () => {
        const child = cube(), parent = new THREE.Group(), document = model(child, parent); parent.position.x = 10;
        const clips = [new THREE.AnimationClip('Move', 2, [new THREE.VectorKeyframeTrack('Cube.position', [0, 2], [0, 0, 0, 2, 0, 0])])]; expect(() => reparentEditorObject(document.root, child, parent, clips)).toThrow('动画'); expect(child.parent).toBe(document.root);
        const { document: rig, mesh } = riggedModel(), newParent = new THREE.Group(); rig.root.add(newParent); expect(() => reparentEditorObject(rig.root, mesh, newParent, rig.clips)).toThrow('骨骼');
    });
    it('protects meshes animated through an ancestor or UUID before destructive topology operations', () => {
        const parent = new THREE.Group(), mesh = cube(); parent.name = 'Mover'; parent.add(mesh); model(parent);
        expect(() => assertStaticMesh(mesh, [new THREE.AnimationClip('Move', 1, [new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, 1, 0, 0])])])).toThrow();
        expect(() => assertStaticMesh(mesh, [new THREE.AnimationClip('Move', 1, [new THREE.VectorKeyframeTrack(`${mesh.uuid}.position`, [0, 1], [0, 0, 0, 1, 0, 0])])])).toThrow();
    });
    it('bakes visible skin and morph deformation into a separate static mesh', () => {
        const { document, mesh, hand } = riggedModel(); hand.position.y = 2; mesh.morphTargetInfluences![0] = .5; document.root.updateMatrixWorld(true); mesh.skeleton.update();
        const expected = mesh.getVertexPosition(0, new THREE.Vector3()), result = staticMeshCopy(mesh);
        expect(new THREE.Vector3().fromBufferAttribute(result.geometry.getAttribute('position'), 0).distanceTo(expected)).toBeLessThan(1e-6); expect(result.geometry.hasAttribute('skinIndex')).toBe(false); expect(result.geometry.morphAttributes).toEqual({}); expect(mesh.geometry.morphAttributes.position).toHaveLength(1);
    });
    it('bakes quantized morph positions without truncation or normalized-integer wrapping', () => {
        const mesh = cube(), original = mesh.geometry.getAttribute('position'); mesh.geometry.setAttribute('position', new THREE.Int16BufferAttribute(Array.from(original.array, value => value * 32766), 3, true));
        mesh.geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(Array.from({ length: original.count * 3 }, (_, i) => i % 3 === 1 ? 2 : 0), 3)]; mesh.geometry.morphTargetsRelative = true; mesh.updateMorphTargets(); mesh.morphTargetInfluences![0] = 1; model(mesh).root.updateMatrixWorld(true);
        const expected = mesh.getVertexPosition(0, new THREE.Vector3()), result = staticMeshCopy(mesh);
        expect(new THREE.Vector3().fromBufferAttribute(result.geometry.getAttribute('position'), 0).distanceTo(expected)).toBeLessThan(1e-5);
    });
    it('bakes sheared and reflected static copies into world vertices without losing shape or winding', () => {
        const mesh = cube(), parent = new THREE.Group(), document = model(parent); parent.scale.set(-2, 1, .5); parent.rotation.y = .3; mesh.rotation.z = .5; mesh.position.x = 2; parent.add(mesh); document.root.updateMatrixWorld(true);
        const expected = new THREE.Box3().setFromObject(mesh), result = staticMeshCopy(mesh), actual = new THREE.Box3().setFromObject(result); expect(actual.min.distanceTo(expected.min)).toBeLessThan(1e-6); expect(actual.max.distanceTo(expected.max)).toBeLessThan(1e-6); expect(volume(result.geometry)).toBeCloseTo(1);
    });
});

describe('HD2D editor materials and boolean geometry', () => {
    it('keeps a multi-material mesh as one editable object through repeated GLB reopen and retains authored child groups', async () => {
        const a = cube('A'), b = cube('B'), document = model(a, b); b.position.x = 2;
        const merged = mergeEditorMeshes([a, b], document.root); merged.name = '多材质实体'; merged.position.y = .5; const id = objectId(merged); a.removeFromParent(); b.removeFromParent(); document.root.add(merged);
        const authored = new THREE.Group(); authored.name = '自建组合'; objectId(authored); authored.add(cube('子对象一'), cube('子对象二')); document.root.add(authored);
        let reopened = document;
        for (let i = 0; i < 3; i++) {
            reopened = await readEditorDocument(await writeEditorDocument(reopened)); const object = findEditorObject(reopened.root, id) as THREE.Mesh;
            expect(object).toBeInstanceOf(THREE.Mesh); expect(object.name).toBe('多材质实体'); expect(object.position.y).toBe(.5); expect(new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).y).toBe(.5); expect(Array.isArray(object.material) && object.material.length).toBe(2); expect(analyzeHd2dGeometry(object.geometry).volume).toBeCloseTo(2);
            expect(reopened.root.getObjectByName('自建组合')?.children.map(child => child.name)).toEqual(['子对象一', '子对象二']);
        }
    });
    it('closes collinear CSG edge junctions after a cut, subdivision and local bevel without losing UV or material groups', async () => {
        const faces = (g: THREE.BufferGeometry) => Array.from({ length: (g.index?.count ?? g.getAttribute('position').count) / 3 }, (_, i) => i);
        const box = new THREE.BoxGeometry(), cut = editHd2dGeometry(box, faces(box), { type: 'cut', normal: [0, 1, 0], constant: -.1, keep: 'both' }), sub = editHd2dGeometry(cut, faces(cut), { type: 'subdivide' }), bevel = editHd2dGeometry(sub, [66], { type: 'bevel', amount: .1, distance: .1 });
        const a = new THREE.Mesh(bevel, new THREE.MeshStandardMaterial()), b = new THREE.Mesh(bevel.clone(), new THREE.MeshStandardMaterial()); a.position.set(-1.5, .5, 0); b.position.set(-1.2, .5, 0);
        const before = bevel.getAttribute('position').array.slice(), result = await booleanEditorMeshes(a, b, 'union'), report = analyzeHd2dGeometry(result.geometry);
        expect(report).toMatchObject({ boundaryEdges: [], nonManifoldEdges: [], inconsistentEdges: [], degenerateFaces: [] }); expect(report.volume).toBeCloseTo(1.30488, 5);
        expect(result.geometry.getAttribute('uv').count).toBe(result.geometry.getAttribute('position').count); expect(result.geometry.groups.length).toBeLessThan(20); expect(bevel.getAttribute('position').array).toEqual(before);
        box.dispose(); cut.dispose(); sub.dispose(); bevel.dispose(); b.geometry.dispose(); result.geometry.dispose();
    });
    it('merges world-space geometry into root space without changing source geometry', () => {
        const a = cube('A'), b = cube('B'), parent = new THREE.Group(), document = model(parent); parent.position.set(5, 2, 1); a.position.x = 1; b.position.x = 4; parent.add(a, b); document.root.position.x = 20; document.root.updateMatrixWorld(true);
        const old = a.geometry.getAttribute('position').array.slice(), expected = new THREE.Box3().setFromObject(parent), merged = mergeEditorMeshes([a, b], document.root); document.root.add(merged); document.root.updateMatrixWorld(true);
        const actual = new THREE.Box3().setFromObject(merged); expect(actual.min.distanceTo(expected.min)).toBeLessThan(1e-6); expect(actual.max.distanceTo(expected.max)).toBeLessThan(1e-6); expect(a.geometry.getAttribute('position').array).toEqual(old); expect(volume(merged.geometry)).toBeCloseTo(2);
    });
    it('preserves vertex colors and secondary UVs used by lightmap and AO materials when merging', () => {
        const a = cube('A'), b = cube('B'), document = model(a, b); b.position.x = 2;
        for (const mesh of [a, b]) { const count = mesh.geometry.getAttribute('position').count; mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => i % 3 === 0 ? 1 : .2), 3)); mesh.geometry.setAttribute('uv1', mesh.geometry.getAttribute('uv').clone()); (mesh.material as THREE.MeshStandardMaterial).vertexColors = true; }
        const result = mergeEditorMeshes([a, b], document.root); expect(result.geometry.hasAttribute('color')).toBe(true); expect(result.geometry.hasAttribute('uv1')).toBe(true); expect(result.geometry.getAttribute('color').count).toBe(result.geometry.getAttribute('position').count);
    });
    it.each([['union', 1.5], ['subtract', .5], ['intersect', .5]] as const)('performs %s with correct signed-solid volume and preserves source data', async (operation, expected) => {
        const a = cube('A'), b = cube('B'); b.position.x = .5; const original = a.geometry.getAttribute('position').array.slice(); model(a, b).root.updateMatrixWorld(true);
        const result = await booleanEditorMeshes(a, b, operation); expect(volume(result.geometry)).toBeCloseTo(expected, 5); expect(analyzeHd2dGeometry(result.geometry).volume).toBeCloseTo(expected, 5); expect(result.geometry.hasAttribute('uv')).toBe(true); expect(a.geometry.getAttribute('position').array).toEqual(original);
    });
    it('handles mirrored operands without silently treating the solid as its complement', async () => {
        const a = cube('A'), b = cube('B'); a.scale.x = -1; b.position.x = .5; model(a, b).root.updateMatrixWorld(true);
        const result = await booleanEditorMeshes(a, b, 'union'); expect(volume(result.geometry)).toBeCloseTo(1.5, 5);
    });
    it('keeps additional UV and color channels during CSG and rejects open operands before evaluation', async () => {
        const a = cube('A'), b = cube('B'); b.position.x = .5;
        for (const mesh of [a, b]) { mesh.geometry.setAttribute('uv1', mesh.geometry.getAttribute('uv').clone()); mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(mesh.geometry.getAttribute('position').count * 3).fill(.5), 3)); }
        const result = await booleanEditorMeshes(a, b, 'intersect'); expect(result.geometry.getAttribute('uv1').count).toBe(result.geometry.getAttribute('position').count); expect(result.geometry.getAttribute('color').getX(0)).toBeCloseTo(.5);
        await expect(booleanEditorMeshes(a, new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial()), 'subtract')).rejects.toThrow('闭合');
    });
    it('keeps CSG results watertight for subsequent union, subtraction and intersection', async () => {
        const a = cube('A'), b = cube('B'), c = cube('C'); b.position.x = .5; c.position.x = 1;
        const first = await booleanEditorMeshes(a, b, 'union'), next = await booleanEditorMeshes(first, c, 'union'); expect(analyzeHd2dGeometry(next.geometry).volume).toBeCloseTo(2);
        expect(analyzeHd2dGeometry((await booleanEditorMeshes(next, a, 'subtract')).geometry).volume).toBeCloseTo(1); expect(analyzeHd2dGeometry((await booleanEditorMeshes(next, b, 'intersect')).geometry).volume).toBeCloseTo(1);
        const rotated = cube('Rotated'); rotated.rotation.y = .3; rotated.position.set(.2, 0, .3); const result = await booleanEditorMeshes(a, rotated, 'union'); expect(analyzeHd2dGeometry(result.geometry).volume).not.toBeNull();
    });
});

describe('HD2D scene lights', () => {
    const direction = (light: THREE.DirectionalLight | THREE.SpotLight) => { light.updateWorldMatrix(true, false); light.target.updateWorldMatrix(true, false); return light.target.getWorldPosition(new THREE.Vector3()).sub(light.getWorldPosition(new THREE.Vector3())).normalize(); };
    it('clones and duplicates actual light target references and keeps canonical targets stable across GLB reloads', async () => {
        const group = new THREE.Group(), light = new THREE.SpotLight(0xffffff, 3, 20, .4, .2, 1.3); group.name = 'Lighting'; light.name = 'Key'; light.rotation.set(.2, .5, -.1); light.target.position.set(0, 0, -1); light.add(light.target); objectId(light); objectId(light.target); group.add(light); const document = model(group);
        const snapshot = cloneEditorDocument(document), cloned = findEditorObject(snapshot.root, objectId(light)) as THREE.SpotLight; expect(cloned.target).toBe(findEditorObject(snapshot.root, objectId(light.target))); expect(cloned.target.parent).toBe(cloned);
        const duplicate = duplicateEditorObject(document, group), copy = duplicate.children[0] as THREE.SpotLight; expect(copy.target.parent).toBe(copy); expect(copy.target).not.toBe(light.target);
        const expected = direction(light), restored = await readEditorDocument(await writeEditorDocument(document)), next = findEditorObject(restored.root, objectId(light)) as THREE.SpotLight; expect(direction(next).distanceTo(expected)).toBeLessThan(1e-6); expect(next.decay).toBe(1.3); const children = next.children.length;
        const again = await readEditorDocument(await writeEditorDocument(restored)), final = findEditorObject(again.root, objectId(light)) as THREE.SpotLight; expect(final.children).toHaveLength(children); expect(final.decay).toBe(1.3); expect(light.decay).toBe(1.3);
    });
    it('exports static sibling targets with the same world direction and rejects animated aiming instead of discarding it', async () => {
        const light = new THREE.DirectionalLight(), target = new THREE.Object3D(), child = cube('LampChild'), document = model(light, target); light.name = 'Sun'; target.name = 'Aim'; light.target = target; light.position.set(2, 3, 1); light.scale.set(1, 2, .5); light.rotation.y = .4; target.position.set(-1, 1, 2); child.position.x = 2; light.add(child); objectId(light); objectId(target); document.root.updateMatrixWorld(true);
        const expected = direction(light), childWorld = child.matrixWorld.clone(), restored = await readEditorDocument(await writeEditorDocument(document)), next = findEditorObject(restored.root, objectId(light)) as THREE.DirectionalLight; restored.root.updateMatrixWorld(true);
        expect(direction(next).distanceTo(expected)).toBeLessThan(1e-6); expect(matrixError(findEditorObject(restored.root, objectId(child))!.matrixWorld, childWorld)).toBeLessThan(1e-6); expect(light.target).toBe(target); expect(light.parent).toBe(document.root);
        document.clips = [new THREE.AnimationClip('Aim', 1, [new THREE.VectorKeyframeTrack('Aim.position', [0, 1], [-1, 1, 2, -2, 1, 2])])]; await expect(writeEditorDocument(document)).rejects.toThrow('灯光目标');
    });
});

describe('HD2D editor animation and GLB round trip', () => {
    it('inserts, replaces and deletes keyframes without rewriting other frames or interpolation', () => {
        const mesh = cube(), clip = new THREE.AnimationClip('Move', 2, [new THREE.VectorKeyframeTrack('Cube.position', [0, 2], [0, 0, 0, 2, 4, 6], THREE.InterpolateDiscrete)]);
        mesh.position.set(1, 2, 3); setEditorKeyframe(clip, mesh, 1, 'position'); const track = clip.tracks[0]; expect(Array.from(track.times)).toEqual([0, 1, 2]); expect(Array.from(track.values)).toEqual([0, 0, 0, 1, 2, 3, 2, 4, 6]); expect(track.getInterpolation()).toBe(THREE.InterpolateDiscrete);
        mesh.position.set(8, 9, 10); setEditorKeyframe(clip, mesh, 1.000001, 'position'); expect(clip.tracks[0].times).toHaveLength(3);
        deleteEditorKeyframe(clip, mesh, 1); expect(Array.from(clip.tracks[0].times)).toEqual([0, 2]); expect(Array.from(clip.tracks[0].values)).toEqual([0, 0, 0, 2, 4, 6]); expect(clip.duration).toBe(2);
    });
    it('updates an existing UUID-bound channel instead of creating two blended tracks for one property', () => {
        const mesh = cube(), clip = new THREE.AnimationClip('Move', 2, [new THREE.VectorKeyframeTrack(`${mesh.uuid}.position`, [0, 2], [0, 0, 0, 2, 0, 0])]); mesh.position.x = 4;
        setEditorKeyframe(clip, mesh, 1, 'position'); expect(clip.tracks).toHaveLength(1); expect(Array.from(clip.tracks[0].times)).toEqual([0, 1, 2]); expect(clip.tracks[0].values[3]).toBe(4);
        deleteEditorKeyframe(clip, mesh, 1); expect(Array.from(clip.tracks[0].times)).toEqual([0, 2]);
    });
    it('renames a bone while retaining valid animation targets and unrelated channels', () => {
        const { document, hand } = riggedModel(); renameEditorObject(document, hand, 'Hand_R'); expect(document.clips[0].tracks[0].name).toBe('Hand_R.position'); expect(document.clips[0].tracks[1].name).toBe('Body.morphTargetInfluences');
        const mixer = new THREE.AnimationMixer(document.root); mixer.clipAction(document.clips[0]).play(); mixer.setTime(1); expect(hand.position.y).toBe(2);
    });
    it('exports and reloads rig, morph targets, clips, IDs, hidden meshes and original keyframe samples', async () => {
        const { document, mesh, hand } = riggedModel(), hidden = cube('Hidden'); hidden.visible = false; hidden.userData.hd2dHidden = true; document.root.add(hidden);
        const blob = await writeEditorDocument(document), restored = await readEditorDocument(blob), body = findEditorObject(restored.root, objectId(mesh)) as THREE.SkinnedMesh, restoredHand = findEditorObject(restored.root, objectId(hand)) as THREE.Bone;
        expect(body).toBeInstanceOf(THREE.SkinnedMesh); expect(body.skeleton.bones).toHaveLength(2); expect(body.geometry.morphAttributes.position).toHaveLength(1); expect(restored.clips).toHaveLength(1); expect(restored.clips[0].tracks).toHaveLength(2); expect(findEditorObject(restored.root, objectId(hidden))?.visible).toBe(false);
        const mixer = new THREE.AnimationMixer(restored.root); mixer.clipAction(restored.clips[0]).play(); mixer.setTime(1); expect(restoredHand.position.y).toBeCloseTo(2); expect(body.morphTargetInfluences![0]).toBeCloseTo(.5);
        expect(Array.from(restored.clips[0].tracks.find(track => track.name.includes('Hand'))!.times)).toEqual([0, 2]);
    });
    it('exports saved rest channels while retaining explicit changes to unanimated transforms', async () => {
        const { document, hand, mesh } = riggedModel(), loaded = await readEditorDocument(await writeEditorDocument(document)), body = findEditorObject(loaded.root, objectId(mesh)) as THREE.SkinnedMesh, bone = findEditorObject(loaded.root, objectId(hand))!;
        bone.position.y = 9; bone.scale.setScalar(2); body.morphTargetInfluences![0] = .8;
        const restored = await readEditorDocument(await writeEditorDocument(loaded)), nextBone = findEditorObject(restored.root, objectId(hand))!, nextBody = findEditorObject(restored.root, objectId(mesh)) as THREE.SkinnedMesh;
        expect(nextBone.position.y).toBe(1); expect(nextBone.scale.toArray()).toEqual([2, 2, 2]); expect(nextBody.morphTargetInfluences![0]).toBe(0); expect(bone.position.y).toBe(9);
    });
    it('retains cubic-spline tangents and interpolation across clone, delete and GLB round trips', async () => {
        const source = new Document(), buffer = source.createBuffer(), positions = source.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])).setBuffer(buffer), mesh = source.createMesh().addPrimitive(source.createPrimitive().setAttribute('POSITION', positions)), node = source.createNode('Motion').setMesh(mesh); source.createScene().addChild(node);
        const times = source.createAccessor().setType('SCALAR').setArray(new Float32Array([0, 1, 2])).setBuffer(buffer), values = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 2, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0]), output = source.createAccessor().setType('VEC3').setArray(values).setBuffer(buffer);
        const sampler = source.createAnimationSampler().setInput(times).setOutput(output).setInterpolation('CUBICSPLINE'); source.createAnimation('Spline').addSampler(sampler).addChannel(source.createAnimationChannel().setTargetNode(node).setTargetPath('translation').setSampler(sampler));
        const loaded = await readEditorDocument(new Blob([await new WebIO().writeBinary(source)])), next = cloneEditorDocument(loaded), target = next.root.getObjectByName('Motion')!;
        expect(() => setEditorKeyframe(next.clips[0], target, .5, 'position')).toThrow('三次样条'); expect(Array.from(next.clips[0].tracks[0].values)).toEqual(Array.from(values));
        deleteEditorKeyframe(next.clips[0], target, 1); const restored = await readEditorDocument(await writeEditorDocument(next)), track = restored.clips[0].tracks[0];
        expect(Array.from(track.times)).toEqual([0, 2]); expect(Array.from(track.values)).toEqual([...values.slice(0, 9), ...values.slice(18)]); expect((track as unknown as { createInterpolant: { isInterpolantFactoryMethodGLTFCubicSpline: boolean } }).createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline).toBe(true);
    });
});
