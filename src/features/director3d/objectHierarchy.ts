import * as THREE from 'three';
import type { CameraObject, SceneObject, Vec3 } from './types';
import { wouldCreateParentCycle, normalizeObjectHierarchy } from './objectHierarchyPure';

export { wouldCreateParentCycle, normalizeObjectHierarchy };

const round = (value: number) => Number(value.toFixed(4));
const vec3 = (value: THREE.Vector3): Vec3 => [round(value.x), round(value.y), round(value.z)];

const objectScale = (object: SceneObject): Vec3 => (
    'scale' in object && object.scale ? object.scale : [1, 1, 1]
);

/** 与视口一致：相机局部朝向由 position -> lookAt 决定，其余对象使用欧拉旋转。 */
const localQuaternion = (object: SceneObject) => {
    if (object.kind === 'camera') {
        const camera = new THREE.PerspectiveCamera();
        camera.position.set(...object.position);
        camera.lookAt(new THREE.Vector3(...object.lookAt));
        if (Math.abs(object.rotation[2] ?? 0) > 1e-4) {
            camera.rotateZ(THREE.MathUtils.degToRad(object.rotation[2]));
        }
        return camera.quaternion.clone();
    }
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(
        THREE.MathUtils.degToRad(object.rotation[0]),
        THREE.MathUtils.degToRad(object.rotation[1]),
        THREE.MathUtils.degToRad(object.rotation[2]),
        'XYZ',
    ));
};

export const localMatrixOf = (object: SceneObject) => new THREE.Matrix4().compose(
    new THREE.Vector3(...object.position),
    localQuaternion(object),
    new THREE.Vector3(...objectScale(object)),
);

export const worldMatrixOf = (objects: SceneObject[], objectId: string): THREE.Matrix4 => {
    const byId = new Map(objects.map((object) => [object.id, object]));
    const chain: SceneObject[] = [];
    const seen = new Set<string>();
    let current = byId.get(objectId);
    while (current && !seen.has(current.id)) {
        chain.unshift(current);
        seen.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return chain.reduce((matrix, object) => matrix.multiply(localMatrixOf(object)), new THREE.Matrix4());
};

/**
 * 改变父级但保持当前世界姿态不动。返回原数组表示关系无效或没有变化。
 * 与 AE 一样，建立父级后对象的变换值切换为相对父级的局部值。
 */
export const reparentObjects = (objects: SceneObject[], childId: string, parentId: string | null): SceneObject[] => {
    const child = objects.find((object) => object.id === childId);
    const normalizedParentId = parentId || null;
    if (!child || child.parentId === normalizedParentId) return objects;
    if (normalizedParentId && !objects.some((object) => object.id === normalizedParentId)) return objects;
    if (wouldCreateParentCycle(objects, childId, normalizedParentId)) return objects;

    const childWorld = worldMatrixOf(objects, childId);
    const oldParentWorld = child.parentId ? worldMatrixOf(objects, child.parentId) : new THREE.Matrix4();
    const newParentWorld = normalizedParentId ? worldMatrixOf(objects, normalizedParentId) : new THREE.Matrix4();
    const local = new THREE.Matrix4().copy(newParentWorld).invert().multiply(childWorld);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    local.decompose(position, quaternion, scale);
    const euler = new THREE.Euler().setFromQuaternion(quaternion, 'XYZ');
    const patch: Partial<SceneObject> & { parentId: string | null } = {
        parentId: normalizedParentId,
        position: vec3(position),
        rotation: [
            round(THREE.MathUtils.radToDeg(euler.x)),
            round(THREE.MathUtils.radToDeg(euler.y)),
            round(THREE.MathUtils.radToDeg(euler.z)),
        ],
    };
    if ('scale' in child) (patch as { scale: Vec3 }).scale = vec3(scale);

    if (child.kind === 'camera') {
        const worldLookAt = new THREE.Vector3(...(child as CameraObject).lookAt).applyMatrix4(oldParentWorld);
        (patch as Partial<CameraObject>).lookAt = vec3(worldLookAt.applyMatrix4(newParentWorld.clone().invert()));
    }

    return objects.map((object) => object.id === childId ? ({ ...object, ...patch } as SceneObject) : object);
};

/** 删除父级前把它的直属子级解除链接，并保持子级世界姿态。 */
export const detachChildrenBeforeDelete = (objects: SceneObject[], deleteIds: Set<string>) => {
    let next = objects;
    objects.forEach((object) => {
        if (!deleteIds.has(object.id) && object.parentId && deleteIds.has(object.parentId)) {
            next = reparentObjects(next, object.id, null);
        }
    });
    return next;
};
