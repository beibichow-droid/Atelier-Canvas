import { describe, expect, it, vi } from 'vitest';
import {
    resolveCanvasCreateWorldPosition,
    resolveConnectionDropNodePosition,
    resolveConnectionDropPort,
} from '../canvasCreatePosition';

describe('resolveCanvasCreateWorldPosition', () => {
    it('keeps the pointer world anchor even when the menu was visually moved', () => {
        const fallback = vi.fn(() => ({ x: 999, y: 999 }));

        expect(
            resolveCanvasCreateWorldPosition(
                { x: 420, y: 300, worldX: 125.5, worldY: -80.25 },
                fallback,
            ),
        ).toEqual({ x: 125.5, y: -80.25 });
        expect(fallback).not.toHaveBeenCalled();
    });

    it('falls back from the original cursor client point when no world anchor exists', () => {
        const fallback = vi.fn((x: number, y: number) => ({ x: x / 2, y: y / 2 }));

        expect(
            resolveCanvasCreateWorldPosition({ x: 420, y: 300 }, fallback),
        ).toEqual({ x: 210, y: 150 });
        expect(fallback).toHaveBeenCalledWith(420, 300);
    });

    it('lands the new input port on the drop point when the wire comes from upstream', () => {
        expect(resolveConnectionDropPort({ sourceNodeId: 'video' })).toBe('input');
        expect(resolveConnectionDropNodePosition(
            { x: 800, y: 400 },
            { w: 444, h: 250 },
            'input',
        )).toEqual({ x: 800, y: 275 });
    });

    it('lands the new output port on the drop point when the wire is pulled backward', () => {
        expect(resolveConnectionDropPort({ targetNodeId: 'gen-video' })).toBe('output');
        expect(resolveConnectionDropNodePosition(
            { x: 800, y: 400 },
            { w: 250, h: 250 },
            'output',
        )).toEqual({ x: 550, y: 275 });
    });

    it('leaves blank-canvas creation unshifted', () => {
        expect(resolveConnectionDropPort({})).toBeNull();
    });
});
