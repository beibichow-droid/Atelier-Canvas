import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyClayTones, clayToneColor, clayToneFromColor, clayToneMaterial } from './clayTone';

describe('clay tones', () => {
    it('sorts colors into tones by luminance and drops hue', () => {
        expect(clayToneFromColor('#ffffff')).toBe('light');
        expect(clayToneFromColor('#b0b0b0')).toBe('body');
        expect(clayToneFromColor('#ff0000')).toBe('detail');
        expect(clayToneFromColor('#000000')).toBe('detail');
    });

    it('orders the four greys from light to detail', () => {
        const l = (tone: Parameters<typeof clayToneColor>[0]) => clayToneColor(tone).getHSL({ h: 0, s: 0, l: 0 }).l;
        expect(l('light')).toBeGreaterThan(l('body'));
        expect(l('body')).toBeGreaterThan(l('secondary'));
        expect(l('secondary')).toBeGreaterThan(l('detail'));
    });

    it('replaces materials and keeps part roles relative to the chosen body tone', () => {
        const group = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: '#884422', map: new THREE.Texture() }));
        body.material.userData.clayTone = 'body';
        const leg = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
        leg.userData.clayTone = 'detail';
        group.add(body, leg);
        applyClayTones(group, 'secondary');
        expect(body.material).toBe(clayToneMaterial('secondary'));
        expect(leg.material).toBe(clayToneMaterial('detail'));
        expect((body.material as THREE.MeshStandardMaterial).map).toBeNull();
    });
});
