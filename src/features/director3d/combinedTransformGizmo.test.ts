import { expect, it } from 'vitest';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { enableUniversalGizmo } from './combinedTransformGizmo';

it.each([true, false])('uses the character foot origin when flagged: %s', (atOrigin) => {
    const scene = new THREE.Scene();
    const parent = new THREE.Group();
    parent.position.set(-3, 1, 2);
    parent.rotation.y = 0.4;
    parent.scale.setScalar(1.5);
    scene.add(parent);
    const object = new THREE.Group();
    object.position.set(2, 0.5, 1);
    object.rotation.y = 0.2;
    object.scale.set(1, 2, 1);
    object.userData.gizmoPivotAtOrigin = atOrigin;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1));
    body.position.y = 1;
    object.add(body);
    parent.add(object);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(5, 6, 10);
    camera.lookAt(0, 1, 0);
    const controls = new TransformControls(camera);
    enableUniversalGizmo(controls);
    controls.attach(object);
    const helper = controls.getHelper();
    scene.add(helper);
    scene.updateMatrixWorld(true);
    const expected = object.localToWorld(new THREE.Vector3(0, atOrigin ? 0 : 1, 0));
    const gizmo = helper.children.find((child) => child.type === 'TransformControlsGizmo')! as THREE.Object3D & {
        gizmo: Record<'translate' | 'rotate' | 'scale', THREE.Object3D>;
    };
    for (const mode of ['translate', 'rotate', 'scale'] as const) {
        for (const handle of gizmo.gizmo[mode].children) {
            expect(handle.position.distanceTo(expected)).toBeLessThan(1e-6);
        }
    }
});

it('keeps only the requested mode pickable and places imported models at their foot bounds', () => {
    const scene = new THREE.Scene(), object = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2));
    object.userData.gizmoPivotAtFoot = true; object.position.set(1, 2, 0); scene.add(object);
    const camera = new THREE.PerspectiveCamera(50, 1, .1, 100); camera.position.set(5, 6, 10); camera.lookAt(0, 1, 0);
    const controls = new TransformControls(camera), universal = enableUniversalGizmo(controls); controls.attach(object); scene.add(controls.getHelper());
    const gizmo = controls.getHelper().children.find(child => child.type === 'TransformControlsGizmo')! as THREE.Object3D & { gizmo: Record<'translate' | 'rotate' | 'scale', THREE.Object3D> };
    for (const mode of ['translate', 'rotate', 'scale'] as const) {
        universal.setMode(mode); scene.updateMatrixWorld(true);
        expect(gizmo.gizmo[mode].children.some(handle => handle.visible)).toBe(true);
        for (const other of ['translate', 'rotate', 'scale'] as const) for (const handle of gizmo.gizmo[other].children) {
            if (other !== mode) expect(handle.visible).toBe(false);
            expect(handle.position.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-6);
        }
    }
    universal.setMode('all'); scene.updateMatrixWorld(true);
    for (const mode of ['translate', 'rotate', 'scale'] as const) expect(gizmo.gizmo[mode].children.some(handle => handle.visible)).toBe(true);
    controls.detach(); object.geometry.dispose();
});
