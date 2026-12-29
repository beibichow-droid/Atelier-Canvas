import { expect, it } from 'vitest';
import {
    LOCATE_ANIMATION_DURATION_MS,
    LOCATE_ANIMATION_MAX_NODES_DEFAULT,
    clampLocateAnimationMaxNodes,
    resolveLocateAnimationDuration,
} from './locateAnimation';

it('clamps and snaps the locate-animation node cap', () => {
    expect(clampLocateAnimationMaxNodes(Number.NaN)).toBe(LOCATE_ANIMATION_MAX_NODES_DEFAULT);
    expect(clampLocateAnimationMaxNodes(10)).toBe(50);
    expect(clampLocateAnimationMaxNodes(999)).toBe(500);
    expect(clampLocateAnimationMaxNodes(120)).toBe(100);
});

it('skips the camera tween when the canvas is over the node cap', () => {
    expect(resolveLocateAnimationDuration(100, 100)).toBe(LOCATE_ANIMATION_DURATION_MS);
    expect(resolveLocateAnimationDuration(101, 100)).toBe(0);
});
