import { describe, expect, it } from 'vitest';
import type { CanvasDoodleStroke, CanvasTextBox } from '../../app/canvasDoodle';
import {
    filterCanvasDoodleStrokesForViewport,
    filterCanvasTextBoxesForViewport,
} from '../canvasOverlayViewportCull';

const view = { x: 0, y: 0, zoom: 1 };

function textBox(id: string, x: number, y: number): CanvasTextBox {
    return {
        id,
        x,
        y,
        width: 120,
        height: 60,
        text: id,
        fontSize: 20,
        color: '#111',
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        align: 'left',
    };
}

function stroke(id: string, x: number, y: number): CanvasDoodleStroke {
    return {
        id,
        points: [{ x, y }, { x: x + 20, y: y + 20 }],
        color: '#111',
        width: 4,
    };
}

describe('canvas overlay viewport culling', () => {
    it('unmounts text boxes outside the viewport band and keeps forced items', () => {
        const items = [textBox('visible', 20, 20), textBox('off', 2000, 2000)];
        expect(filterCanvasTextBoxesForViewport(items, view, 800, 600).map((item) => item.id))
            .toEqual(['visible']);
        expect(
            filterCanvasTextBoxesForViewport(items, view, 800, 600, new Set(['off']))
                .map((item) => item.id),
        ).toEqual(['visible', 'off']);
    });

    it('unmounts offscreen doodle paths and keeps selected strokes', () => {
        const strokes = [stroke('visible', 40, 40), stroke('off', -1800, -1600)];
        expect(filterCanvasDoodleStrokesForViewport(strokes, view, 800, 600).map((item) => item.id))
            .toEqual(['visible']);
        expect(
            filterCanvasDoodleStrokesForViewport(strokes, view, 800, 600, new Set(['off']))
                .map((item) => item.id),
        ).toEqual(['visible', 'off']);
    });

    it('does not cull before the viewport is measured', () => {
        const items = [textBox('a', 2000, 2000)];
        expect(filterCanvasTextBoxesForViewport(items, view, 0, 0)).toBe(items);
    });
});
