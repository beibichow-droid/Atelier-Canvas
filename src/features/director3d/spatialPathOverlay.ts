import * as THREE from 'three';
import type { SpatialPathPolyline } from './spatialPaths';
import type { DirectorSceneSettings, Vec3 } from './types';

export const PATH_LAYER = 1;
export const LABEL_LAYER = 2;
export const HEIGHT_LAYER = 3;

const markerGeo = new THREE.SphereGeometry(1, 10, 8);

export const applyViewLayers = (camera: THREE.Camera, settings: DirectorSceneSettings, playing = false) => {
    camera.layers.enable(0);
    if (!playing && settings.showMotionPaths !== false) camera.layers.enable(PATH_LAYER);
    else camera.layers.disable(PATH_LAYER);
    if (!playing && settings.showLabels) camera.layers.enable(LABEL_LAYER);
    else camera.layers.disable(LABEL_LAYER);
    if (!playing && settings.showHeightLines) camera.layers.enable(HEIGHT_LAYER);
    else camera.layers.disable(HEIGHT_LAYER);
};

const disposeChild = (object: THREE.Object3D) => {
    object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.geometry && mesh.geometry !== markerGeo) mesh.geometry.dispose();
        const material = (child as THREE.Mesh).material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else if (material) material.dispose();
    });
};

const clearGroup = (group: THREE.Group) => {
    [...group.children].forEach((child) => {
        group.remove(child);
        disposeChild(child);
    });
};

const addPolyline = (group: THREE.Group, path: SpatialPathPolyline, includeHover?: Vec3 | null) => {
    const points = includeHover && path.id.startsWith('draft:')
        ? [...path.points, includeHover]
        : path.points;
    if (points.length === 0) return;
    const color = new THREE.Color(path.color);
    if (points.length >= 2) {
        const geometry = new THREE.BufferGeometry().setFromPoints(points.map((point) => new THREE.Vector3(...point)));
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.92, depthTest: false }));
        line.layers.set(PATH_LAYER);
        line.frustumCulled = false;
        line.renderOrder = 8;
        group.add(line);
    }
    const mesh = new THREE.InstancedMesh(markerGeo, new THREE.MeshBasicMaterial({ color, depthTest: false }), points.length);
    mesh.layers.set(PATH_LAYER);
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;
    mesh.userData.directorStagePathMarkerRadiusPx = 5;
    const dummy = new THREE.Object3D();
    points.forEach((point, index) => {
        dummy.position.set(...point);
        dummy.scale.setScalar(0.055);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
};

export const syncPathOverlay = (group: THREE.Group, paths: SpatialPathPolyline[], hover?: Vec3 | null) => {
    clearGroup(group);
    paths.forEach((path) => addPolyline(group, path, hover));
};

export const syncHeightLine = (group: THREE.Group, from: Vec3 | null, groundY: number) => {
    clearGroup(group);
    if (!from) return;
    const top = new THREE.Vector3(from[0], from[1], from[2]);
    const bottom = new THREE.Vector3(from[0], groundY, from[2]);
    const geometry = new THREE.BufferGeometry().setFromPoints([bottom, top]);
    const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({
        color: 0xaab8ff,
        dashSize: 0.12,
        gapSize: 0.08,
        depthTest: false,
    }));
    line.computeLineDistances();
    line.layers.set(HEIGHT_LAYER);
    line.frustumCulled = false;
    line.renderOrder = 7;
    group.add(line);
};

export const scalePathMarkers = (group: THREE.Group, camera: THREE.Camera) => {
    const dummy = new THREE.Object3D();
    group.traverse((child) => {
        const mesh = child as THREE.InstancedMesh;
        const radiusPx = mesh.userData.directorStagePathMarkerRadiusPx as number | undefined;
        if (!radiusPx || !mesh.isInstancedMesh) return;
        const count = mesh.count;
        for (let i = 0; i < count; i += 1) {
            mesh.getMatrixAt(i, dummy.matrix);
            dummy.matrix.decompose(dummy.position, dummy.quaternion, dummy.scale);
            const distance = dummy.position.distanceTo(camera.position);
            const scale = Math.max(0.03, Math.min(0.16, distance * 0.012));
            dummy.scale.setScalar(scale);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
    });
};
