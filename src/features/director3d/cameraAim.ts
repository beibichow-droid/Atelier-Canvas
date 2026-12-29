import * as THREE from 'three';
import type { Vec3 } from './types';

const wrapDeg180 = (deg: number) => {
    let value = ((deg + 180) % 360 + 360) % 360 - 180;
    if (value === -180) value = 180;
    return value;
};

const lookAtCamera = (position: Vec3, lookAt: Vec3) => {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(position[0], position[1], position[2]);
    cam.up.set(0, 1, 0);
    cam.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    cam.updateMatrixWorld(true);
    return cam;
};

/** lookAt 重建后的相对滚转（荷兰角）。不是 mesh 欧拉角 Z——俯拍时那个 Z 经常是 ±180，再叠上去画面会倒。 */
export const relativeViewRollDeg = (position: Vec3, lookAt: Vec3, quaternion: THREE.Quaternion): number => {
    const aim = lookAtCamera(position, lookAt);
    const relative = aim.quaternion.clone().invert().multiply(quaternion);
    const euler = new THREE.Euler().setFromQuaternion(relative, 'XYZ');
    return wrapDeg180(THREE.MathUtils.radToDeg(euler.z));
};

/** 旧数据里 Z 往往是 lookAt 欧拉分解的 ±180，不是荷兰角。 */
export const sanitizeViewRollDeg = (roll: number): number => {
    const wrapped = wrapDeg180(roll);
    if (Math.abs(wrapped) > 135) return wrapDeg180(wrapped - Math.sign(wrapped) * 180);
    return wrapped;
};

export const cameraRotationFromPose = (position: Vec3, lookAt: Vec3, quaternion: THREE.Quaternion): Vec3 => {
    const aim = lookAtCamera(position, lookAt);
    const euler = new THREE.Euler().setFromQuaternion(aim.quaternion, 'XYZ');
    return [
        Number(THREE.MathUtils.radToDeg(euler.x).toFixed(2)),
        Number(THREE.MathUtils.radToDeg(euler.y).toFixed(2)),
        Number(sanitizeViewRollDeg(relativeViewRollDeg(position, lookAt, quaternion)).toFixed(2)),
    ];
};

/** 用机位欧拉角推出注视点，旋转滑杆才能写进朝向 K 帧。 */
export const lookAtFromRotation = (position: Vec3, rotationDeg: Vec3, currentLookAt: Vec3): Vec3 => {
    const dist = Math.max(
        0.35,
        Math.hypot(
            currentLookAt[0] - position[0],
            currentLookAt[1] - position[1],
            currentLookAt[2] - position[2],
        ),
    );
    const cam = new THREE.Object3D();
    cam.position.set(position[0], position[1], position[2]);
    cam.rotation.set(
        THREE.MathUtils.degToRad(rotationDeg[0]),
        THREE.MathUtils.degToRad(rotationDeg[1]),
        THREE.MathUtils.degToRad(rotationDeg[2]),
    );
    cam.updateMatrixWorld(true);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).multiplyScalar(dist);
    return [position[0] + dir.x, position[1] + dir.y, position[2] + dir.z];
};
