import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    aggregatePinStates,
    collectPinGroups,
    isPinnableNode,
    parseColorPins,
    pinDotsWidth,
    pinHexToRgba,
    pinSelectorWidth,
    pinTooltip,
    pinTriggerWidth,
    PIN_TOOLBAR_NODE_TYPES,
    toggleColorPin,
    withColorPins,
} from '../canvasColorPins';
import { applyClearPinsOnNodes, applyRemoveAllFromGroup, applyTogglePinOnNodes } from '../../stores/canvasPinActionsStore';

function node(partial: Partial<CanvasNode> & { id: string }): CanvasNode {
    return {
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        ...partial,
    } as CanvasNode;
}

describe('canvasColorPins', () => {
    it('parses and toggles valid color ids only', () => {
        expect(parseColorPins(node({ id: 'a', settings: { colorPins: ['F0606B', 'nope', 'F0606B'] } }))).toEqual(['F0606B']);
        expect(toggleColorPin(['F0606B'], '4EA8FF')).toEqual(['F0606B', '4EA8FF']);
        expect(toggleColorPin(['F0606B', '4EA8FF'], 'F0606B')).toEqual(['4EA8FF']);
        expect(toggleColorPin([], 'zzzzzz')).toEqual([]);
    });

    it('hosts pin on the compact painting-node toolbars', () => {
        expect(PIN_TOOLBAR_NODE_TYPES.has('topaz-upscale')).toBe(true);
        expect(PIN_TOOLBAR_NODE_TYPES.has('jimeng-super-resolution')).toBe(true);
        expect(PIN_TOOLBAR_NODE_TYPES.has('fal-rembg')).toBe(true);
        expect(PIN_TOOLBAR_NODE_TYPES.has('virtual-try-on')).toBe(true);
        expect(PIN_TOOLBAR_NODE_TYPES.has('video-relight')).toBe(true);
        expect(PIN_TOOLBAR_NODE_TYPES.has('gen-music')).toBe(true);
        expect(PIN_TOOLBAR_NODE_TYPES.has('gen-speech')).toBe(true);
    });

    it('treats text as always pinnable and media as needing content', () => {
        expect(isPinnableNode(node({ id: 't', type: 'text-node' }))).toBe(true);
        expect(isPinnableNode(node({ id: 'empty' }))).toBe(false);
        expect(isPinnableNode(node({ id: 'img', content: 'https://x/a.png' }))).toBe(true);
        expect(isPinnableNode(node({ id: 'tile', type: 'image-tile', content: 'https://x/a.png' }))).toBe(false);
        expect(isPinnableNode(node({ id: 'ghost', type: 'text-node', settings: { _ghost: true } }))).toBe(false);
        expect(isPinnableNode(node({ id: 'chart', type: 'storyboard-chart-node', content: 'https://x/a.png' }))).toBe(false);
        expect(isPinnableNode(node({ id: 'preview', type: 'preview', content: 'https://x/a.png' }))).toBe(false);
        expect(isPinnableNode(node({ id: 'timeline', type: 'video-timeline', content: 'https://x/a.mp4', settings: { colorPins: ['EDC63D'] } }))).toBe(false);
        expect(parseColorPins(node({ id: 'timeline', type: 'video-timeline', settings: { colorPins: ['EDC63D'] } }))).toEqual([]);
        expect(isPinnableNode(node({ id: 'upscale', type: 'image-upscale', content: 'https://x/a.png', settings: { colorPins: ['F0606B'] } }))).toBe(false);
        expect(parseColorPins(node({ id: 'upscale', type: 'image-upscale', settings: { colorPins: ['F0606B'] } }))).toEqual([]);
    });

    it('groups pinned nodes by palette order', () => {
        const groups = collectPinGroups([
            withColorPins(node({ id: 'a', content: 'x' }), ['A55CF0', 'F0606B']),
            withColorPins(node({ id: 'b', content: 'x' }), ['F0606B']),
        ]);
        expect(groups.map((group) => [group.color.id, group.count])).toEqual([
            ['F0606B', 2],
            ['A55CF0', 1],
        ]);
    });

    it('writes pin patches without copying unrelated nodes', () => {
        const a = node({ id: 'a', content: 'x' });
        const b = node({ id: 'b', content: 'x' });
        const next = applyTogglePinOnNodes([a, b], ['a'], 'F0606B');
        expect(next[0]).not.toBe(a);
        expect(next[1]).toBe(b);
        expect(parseColorPins(next[0])).toEqual(['F0606B']);
        const cleared = applyRemoveAllFromGroup(next, 'F0606B');
        expect(parseColorPins(cleared[0])).toEqual([]);
        expect(pinHexToRgba('#4EA8FF', 0.6)).toBe('rgba(78, 168, 255, 0.6)');
        expect(pinTooltip(['F0606B', '4EA8FF'])).toBe('已添加：红色、蓝色');
        expect(pinTooltip([])).toBe('添加标签');
    });

    it('aggregates multi-select as none / partial / all', () => {
        const states = aggregatePinStates([
            withColorPins(node({ id: 'a', content: 'x' }), ['F0606B', '4EA8FF']),
            withColorPins(node({ id: 'b', content: 'x' }), ['F0606B']),
        ]);
        expect(states.F0606B).toBe('all');
        expect(states['4EA8FF']).toBe('partial');
        expect(states.A55CF0).toBe('none');
    });

    it('fills mixed selection and can clear all pins', () => {
        const a = withColorPins(node({ id: 'a', content: 'x' }), ['F0606B']);
        const b = node({ id: 'b', content: 'x' });
        const filled = applyTogglePinOnNodes([a, b], ['a', 'b'], 'F0606B');
        expect(parseColorPins(filled[0])).toEqual(['F0606B']);
        expect(parseColorPins(filled[1])).toEqual(['F0606B']);
        const cleared = applyClearPinsOnNodes(filled, ['a', 'b']);
        expect(parseColorPins(cleared[0])).toEqual([]);
        expect(parseColorPins(cleared[1])).toEqual([]);
    });

    it('uses overlapping-dot geometry from the tag palette', () => {
        expect(pinDotsWidth(1)).toBe(14);
        expect(pinDotsWidth(5)).toBe(46);
        expect(pinTriggerWidth(0)).toBe(24);
        expect(pinTriggerWidth(3)).toBe(40);
        expect(pinSelectorWidth(5)).toBe(224);
        expect(pinSelectorWidth(6)).toBe(260);
    });
});
