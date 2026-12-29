import * as THREE from 'three';
import { PLAN_VIEW, type PlanMarkerKind, type PlanViewMarker } from './planViewTheme';
import type { CameraObject, SceneObject } from './types';

const _world = new THREE.Vector3();
const _projected = new THREE.Vector3();

const markerKindOf = (object: SceneObject): PlanMarkerKind | null => {
    if (object.kind === 'character') return 'person';
    if (object.kind === 'geometry' || object.kind === 'prop') return 'object';
    if (object.kind === 'light') return 'light';
    if (object.kind === 'camera') return 'camera';
    return null;
};

const fallbackColor = (kind: PlanMarkerKind) => (
    kind === 'person' ? PLAN_VIEW.kindFallback.person
        : kind === 'light' ? PLAN_VIEW.kindFallback.light
            : kind === 'camera' ? PLAN_VIEW.kindFallback.camera
                : PLAN_VIEW.kindFallback.object
);

export const applyPlanViewVisuals = (root: THREE.Object3D, object: SceneObject, topView: boolean) => {
    if (object.kind !== 'camera') return;
    root.traverse((child) => {
        if (child.userData.isTopViewPickTarget) {
            child.visible = true;
            return;
        }
        if (child === root) return;
        child.visible = !topView;
    });
};

const projectToScreen = (
    world: THREE.Vector3,
    camera: THREE.Camera,
    width: number,
    height: number,
) => {
    _projected.copy(world).project(camera);
    if (_projected.z < -1 || _projected.z > 1 || Math.abs(_projected.x) > 1.12 || Math.abs(_projected.y) > 1.12) {
        return null;
    }
    return {
        x: (_projected.x * 0.5 + 0.5) * width,
        y: (-_projected.y * 0.5 + 0.5) * height,
    };
};

const objectYawDeg = (object: SceneObject) => {
    if (object.kind === 'camera') {
        const dx = object.lookAt[0] - object.position[0];
        const dz = object.lookAt[2] - object.position[2];
        if (Math.hypot(dx, dz) < 0.001) return 0;
        return THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz));
    }
    return object.rotation[1] ?? 0;
};

export const collectPlanViewMarkers = (
    objects: SceneObject[],
    meshes: Map<string, THREE.Object3D>,
    camera: THREE.Camera,
    width: number,
    height: number,
    selectedId: string | null,
): PlanViewMarker[] => {
    const markers: PlanViewMarker[] = [];
    for (const object of objects) {
        const kind = markerKindOf(object);
        if (!kind || object.kind === 'crowd') continue;
        const mesh = meshes.get(object.id);
        if (!mesh || !mesh.visible) continue;
        mesh.getWorldPosition(_world);
        if (object.kind === 'camera') _world.y = 0.04;
        const screen = projectToScreen(_world, camera, width, height);
        if (!screen) continue;
        const color = object.kind === 'camera'
            ? PLAN_VIEW.kindFallback.camera
            : 'color' in object && object.color ? object.color : fallbackColor(kind);
        markers.push({
            id: object.id,
            kind,
            name: object.name,
            x: screen.x,
            y: screen.y,
            yawDeg: objectYawDeg(object),
            selected: object.id === selectedId,
            color,
            fov: object.kind === 'camera' ? (object as CameraObject).fov : undefined,
        });
    }
    return markers;
};
