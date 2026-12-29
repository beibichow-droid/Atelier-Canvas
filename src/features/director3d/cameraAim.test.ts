import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cameraRotationFromPose, relativeViewRollDeg, sanitizeViewRollDeg } from './cameraAim';

describe('camera roll vs lookAt', () => {
    it('treats a lookAt pose as zero extra roll', () => {
        const position: [number, number, number] = [0, 0.7, 1.2];
        const lookAt: [number, number, number] = [0, 0.1, 0];
        const cam = new THREE.PerspectiveCamera();
        cam.position.set(...position);
        cam.up.set(0, 1, 0);
        cam.lookAt(...lookAt);
        expect(Math.abs(relativeViewRollDeg(position, lookAt, cam.quaternion))).toBeLessThan(1);
        expect(Math.abs(cameraRotationFromPose(position, lookAt, cam.quaternion)[2])).toBeLessThan(1);
    });

    it('keeps a dutch roll instead of writing Euler Z ≈ 180', () => {
        const position: [number, number, number] = [0, 0.7, 1.2];
        const lookAt: [number, number, number] = [0, 0.1, 0];
        const cam = new THREE.PerspectiveCamera();
        cam.position.set(...position);
        cam.lookAt(...lookAt);
        cam.rotateZ(THREE.MathUtils.degToRad(-18));
        const roll = relativeViewRollDeg(position, lookAt, cam.quaternion);
        expect(roll).toBeCloseTo(-18, 0);
        expect(Math.abs(cameraRotationFromPose(position, lookAt, cam.quaternion)[2] + 18)).toBeLessThan(1);
    });

    it('unwraps leftover lookAt Euler Z so the picture does not invert', () => {
        expect(sanitizeViewRollDeg(178)).toBeCloseTo(-2, 0);
        expect(sanitizeViewRollDeg(-175)).toBeCloseTo(5, 0);
        expect(sanitizeViewRollDeg(-18)).toBeCloseTo(-18, 0);
        expect(sanitizeViewRollDeg(0)).toBe(0);
    });
});
