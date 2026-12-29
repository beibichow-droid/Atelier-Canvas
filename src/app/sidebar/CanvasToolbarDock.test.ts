import { describe, expect, it } from 'vitest';
import { canvasToolbarDockClass, doodleToolbarBottomOffset } from './CanvasToolbarDock';

describe('toolbar dock layout projection', () => {
    for (const [inset, expected] of [[16, 'left-4'], [256, 'left-[256px]'], [360, 'left-[360px]']] as const) {
        it(`side ${inset}px uses the existing CSS class`, () => {
            const classes = canvasToolbarDockClass('side', inset).split(' ');
            expect(classes).toContain(expected);
            expect(classes).toContain('left-toolbar-dock-side');
            expect(classes).toContain('-translate-y-1/2');
            expect(classes).toContain('transition-[left]');
            expect(classes.filter(value => value.startsWith('left-')).length).toBe(2);
        });
        it(`bottom ${inset}px centers in the canvas viewport`, () => {
            const classes = canvasToolbarDockClass('bottom', inset);
            expect(classes).toContain('left-toolbar-dock-bottom');
            expect(classes).toContain('absolute');
            expect(classes).toContain('left-1/2');
            expect(classes).toContain('-translate-x-1/2');
            expect(classes).toContain('max-w-full');
            expect(classes).not.toContain('fixed');
            expect(classes).not.toContain('left-[');
            expect(classes).not.toContain('top-1/2');
            expect(classes).not.toMatch(/transition/);
        });
    }
});

describe('doodle toolbar offset against the dock', () => {
    it('sits above the bottom dock and uses the side inset default otherwise', () => {
        expect(doodleToolbarBottomOffset('side', false)).toBe(24);
        expect(doodleToolbarBottomOffset('side', true)).toBe(24);
        expect(doodleToolbarBottomOffset('bottom', true)).toBe(80);
        expect(doodleToolbarBottomOffset('bottom', false)).toBe(96);
    });
});
