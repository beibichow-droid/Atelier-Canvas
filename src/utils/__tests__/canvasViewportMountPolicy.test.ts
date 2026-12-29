import { afterEach, describe, expect, it } from 'vitest';
import {
    consumeCanvasNodeMountFade,
    isCanvasNodeInViewWithHysteresis,
    nextCanvasNodeStickyInView,
    resetCanvasViewportMountPolicyForTests,
    retainCanvasViewportMountPolicy,
    setCanvasOffscreenCullActive,
    shouldOmitOffscreenMediaContent,
    shouldSkipCanvasNodeMountFade,
    skipCanvasNodeMountFade,
    canvasNodeIntersectsWorldCullBand,
    canvasNodeResistsOffscreenCull,
    VIEWPORT_ENTER_PAD_PX,
    VIEWPORT_LEAVE_PAD_PX,
} from '../canvasViewportMountPolicy';

describe('canvasViewportMountPolicy', () => {
    afterEach(() => {
        resetCanvasViewportMountPolicyForTests();
    });

    it('plays mount fade on first appearance, and again after leaving the visible set', () => {
        expect(consumeCanvasNodeMountFade('n1')).toBe(true);
        expect(consumeCanvasNodeMountFade('n1')).toBe(false);
        expect(consumeCanvasNodeMountFade('n2')).toBe(true);
        retainCanvasViewportMountPolicy(['n2']);
        expect(consumeCanvasNodeMountFade('n1')).toBe(true);
    });

    it('skips mount fade for alt-duplicated node ids', () => {
        skipCanvasNodeMountFade(['copy-a', 'copy-b']);
        expect(consumeCanvasNodeMountFade('copy-a')).toBe(false);
        expect(consumeCanvasNodeMountFade('copy-b')).toBe(false);
        expect(consumeCanvasNodeMountFade('other')).toBe(true);
    });

    it('allows fade for media and text nodes that re-enter the viewport', () => {
        expect(shouldSkipCanvasNodeMountFade('text-node')).toBe(false);
        expect(shouldSkipCanvasNodeMountFade('fal-rembg')).toBe(false);
        expect(shouldSkipCanvasNodeMountFade('gen-video')).toBe(false);
        expect(shouldSkipCanvasNodeMountFade('custom-agent')).toBe(false);
        expect(shouldSkipCanvasNodeMountFade('gen-image')).toBe(false);
    });

    it('resists offscreen cull only while text-node / agent are producing', () => {
        expect(canvasNodeResistsOffscreenCull({ type: 'custom-agent', settings: { _agentRunning: true } })).toBe(true);
        expect(canvasNodeResistsOffscreenCull({ type: 'custom-agent', isGenerating: true })).toBe(true);
        expect(canvasNodeResistsOffscreenCull({ type: 'custom-agent', settings: {} })).toBe(false);
        expect(canvasNodeResistsOffscreenCull({ type: 'text-node', settings: { textNodeIsAnalyzing: true } })).toBe(true);
        expect(canvasNodeResistsOffscreenCull({ type: 'text-node', isGenerating: true })).toBe(true);
        expect(canvasNodeResistsOffscreenCull({ type: 'text-node', settings: {} })).toBe(false);
        expect(canvasNodeResistsOffscreenCull({ type: 'gen-image', isGenerating: true }, true)).toBe(false);
        expect(canvasNodeResistsOffscreenCull({ type: 'text-node' }, true)).toBe(true);
    });

    it('keeps agent nodes mounted a bit further outside the cull band', () => {
        const band = { left: 0, top: 0, right: 800, bottom: 600 };
        const justOutside = { type: 'custom-agent', x: 850, y: 0, width: 100, height: 100 };
        const farAway = { type: 'custom-agent', x: 2000, y: 0, width: 100, height: 100 };
        const imageOutside = { type: 'gen-image', x: 850, y: 0, width: 100, height: 100 };
        expect(canvasNodeIntersectsWorldCullBand(justOutside, band)).toBe(true);
        expect(canvasNodeIntersectsWorldCullBand(farAway, band)).toBe(false);
        expect(canvasNodeIntersectsWorldCullBand(imageOutside, band)).toBe(false);
    });

    it('keeps a node in-view after it has entered, even slightly outside the enter pad', () => {
        const geom = {
            screenX: -520,
            screenY: 0,
            screenW: 80,
            screenH: 80,
            viewportW: 800,
            viewportH: 600,
        };
        expect(isCanvasNodeInViewWithHysteresis({ ...geom, sticky: false })).toBe(false);
        expect(isCanvasNodeInViewWithHysteresis({ ...geom, sticky: true })).toBe(true);
        expect(VIEWPORT_LEAVE_PAD_PX).toBeGreaterThan(VIEWPORT_ENTER_PAD_PX);
    });

    it('uses enter/leave pads instead of sticking forever', () => {
        const viewport = { viewportW: 800, viewportH: 600 };
        const inside = { screenX: 10, screenY: 10, screenW: 80, screenH: 80, ...viewport };
        const nearLeave = { screenX: -520, screenY: 0, screenW: 80, screenH: 80, ...viewport };
        const far = { screenX: -2000, screenY: 0, screenW: 80, screenH: 80, ...viewport };
        expect(nextCanvasNodeStickyInView('a', nearLeave)).toBe(false);
        expect(nextCanvasNodeStickyInView('a', inside)).toBe(true);
        expect(nextCanvasNodeStickyInView('a', nearLeave)).toBe(true);
        expect(nextCanvasNodeStickyInView('a', far)).toBe(false);
    });

    it('does not omit media content once the node is treated as in view', () => {
        expect(
            shouldOmitOffscreenMediaContent({
                hasStableMediaContent: true,
                renderQuality: 'low',
                inView: false,
                shellCandidate: true,
            }),
        ).toBe(true);
        expect(
            shouldOmitOffscreenMediaContent({
                hasStableMediaContent: true,
                renderQuality: 'low',
                inView: true,
                shellCandidate: true,
            }),
        ).toBe(false);
        expect(
            shouldOmitOffscreenMediaContent({
                hasStableMediaContent: true,
                renderQuality: 'high',
                inView: false,
                shellCandidate: true,
            }),
        ).toBe(true);
    });

    it('keeps offscreen thumbs when the canvas is not culling', () => {
        setCanvasOffscreenCullActive(false);
        expect(
            shouldOmitOffscreenMediaContent({
                hasStableMediaContent: true,
                renderQuality: 'low',
                inView: false,
                shellCandidate: true,
            }),
        ).toBe(false);
    });

    it('forgets deleted nodes', () => {
        consumeCanvasNodeMountFade('gone');
        nextCanvasNodeStickyInView('gone', {
            screenX: 10, screenY: 10, screenW: 80, screenH: 80, viewportW: 800, viewportH: 600,
        });
        retainCanvasViewportMountPolicy(['keep']);
        expect(consumeCanvasNodeMountFade('gone')).toBe(true);
        expect(nextCanvasNodeStickyInView('gone', {
            screenX: -520, screenY: 0, screenW: 80, screenH: 80, viewportW: 800, viewportH: 600,
        })).toBe(false);
    });
});
