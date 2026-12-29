import { describe, expect, it } from 'vitest';
import {
    baseCameraDistanceForFov,
    evaluateCameraPose,
    evaluateLayerMotion,
    moveParallaxLayerInVisualList,
} from './parallaxMotion';
import {
    assignInitialDepths,
    DEFAULT_LAYER_MOTION,
    DEFAULT_PARALLAX_CAMERA,
    type ParallaxLayer,
} from './parallaxTypes';

function makeLayer(id: string, depth: number): ParallaxLayer {
    return {
        id,
        name: id,
        url: `data:image/png;base64,${id}`,
        depth,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        blur: 0,
        blend: 'normal',
        visible: true,
        locked: false,
        hasAlpha: depth < 1,
        naturalWidth: 1024,
        naturalHeight: 1280,
        motion: { ...DEFAULT_LAYER_MOTION },
    };
}

describe('parallaxMotion & depth helpers', () => {
    it('assigns background depth=1 and spreads foreground layers from 0.8 to 0', () => {
        expect(assignInitialDepths(1)).toEqual([1]);
        expect(assignInitialDepths(2)).toEqual([1, 0.3]);
        expect(assignInitialDepths(4)).toEqual([1, 0.8, 0.4, 0]);
    });

    it('computes exploded 3D camera pose and vertigo FOV shifts cleanly', () => {
        const base = baseCameraDistanceForFov(30);
        expect(base).toBeGreaterThan(1.5);
        const exploded = evaluateCameraPose(DEFAULT_PARALLAX_CAMERA, 1, 6, 'exploded', { x: 0, y: 0 });
        expect(exploded.posX).toBeGreaterThan(0.5);

        const v0 = evaluateCameraPose({ ...DEFAULT_PARALLAX_CAMERA, preset: 'vertigo', mouseParallax: false }, 0, 6, 'framed', { x: 0, y: 0 });
        const vMid = evaluateCameraPose({ ...DEFAULT_PARALLAX_CAMERA, preset: 'vertigo', mouseParallax: false }, 3, 6, 'framed', { x: 0, y: 0 });
        expect(vMid.fov).not.toBe(v0.fov);
    });

    it('evaluates in/loop/out motion smoothly', () => {
        const layer = makeLayer('fg', 0.2);
        layer.motion = { ...DEFAULT_LAYER_MOTION, inPreset: 'popup', inDuration: 1, inDelay: 0, loopPreset: 'float', loopStrength: 1, outPreset: 'fade', outDuration: 1 };
        const start = evaluateLayerMotion(layer, 0, 6);
        const mid = evaluateLayerMotion(layer, 2, 6);
        const end = evaluateLayerMotion(layer, 5.99, 6);
        expect(start.rotX).toBeGreaterThan(1);
        expect(mid.rotX).toBe(0);
        expect(end.opacityMul).toBeLessThan(0.2);
    });

    it('reorders layers via PS-style drag and reassigns smooth depths 0..1', () => {
        const list = [makeLayer('bg', 1), makeLayer('mid', 0.5), makeLayer('fg', 0)];
        // 把最远的 bg 拖到最前的 fg 上方 -> 视觉顺序变为 [bg, fg, mid]，深度重算为 [0, 0.5, 1]
        const next = moveParallaxLayerInVisualList(list, 'bg', 'fg', 'above');
        expect(next.map((l) => [l.id, l.depth])).toEqual([['bg', 0], ['fg', 0.5], ['mid', 1]]);
    });
});
