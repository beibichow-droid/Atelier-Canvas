import { afterEach, expect, it, vi } from 'vitest';
import { createCanvas, DOMMatrix, loadImage, Path2D } from '@napi-rs/canvas';
import { changePatternField, patternAction, patternEnvironment, renderPattern, restorePattern, serializePattern } from '../patternRuntime';
import { ringArray, starRing } from './rings';
import type { PatternGenerator, PatternState } from './types';

const edit = (g: PatternGenerator, s: PatternState, key: string, value: unknown) => changePatternField(g, s, g.groups.flatMap(group => group.fields).find(field => field.key === key)!, value);
afterEach(() => vi.unstubAllGlobals());

it('edits, adds, removes and restores independent stars, retaining at least one', () => {
    const s = restorePattern(starRing), first = { ...s.layers[0] };
    edit(starRing, s, 'selected', 2);
    edit(starRing, s, 'width', 240); edit(starRing, s, 'starColor', '#f12345'); edit(starRing, s, 'satellite', true);
    expect(s.layers[0]).toEqual(first);
    expect(starRing.readField!(s, 'width')).toBe(240);
    patternAction(starRing, s, 'addStar');
    expect(s.layers).toHaveLength(5);
    expect(s.layers[4]).toMatchObject({ width: 240, starColor: '#f12345', satellite: true });
    const svg = renderPattern(starRing, s).toSvg();
    expect(renderPattern(starRing, restorePattern(starRing, serializePattern(s))).toSvg()).toBe(svg);
    for (let i = 0; i < 30; i++) patternAction(starRing, s, 'addStar');
    expect(s.layers).toHaveLength(24);
    for (let i = 0; i < 30; i++) patternAction(starRing, s, 'deleteStar');
    expect(s.layers).toHaveLength(1);
    expect(s.selected).toBe(0);
});

it('moves a star on the first drag event and never picks up a drag started on blank space', () => {
    const s = restorePattern(starRing); Object.assign(s, { a: 600, b: 300, tilt: 0 });
    const e = patternEnvironment(starRing, s); s.layers[0].angle = 0;
    expect(starRing.onClick!(s, e, { x: e.cx + 600, y: e.cy })).toBe(true);
    expect(starRing.onDrag!(s, e, { x: e.cx, y: e.cy + 300 })).toBe(true);
    expect(s.layers[0].angle).toBeCloseTo(90);
    expect(serializePattern(s)).not.toContain('__drag');
    starRing.onDragEnd!(s);
    expect(starRing.onDrag!(s, e, { x: e.cx - 600, y: e.cy })).toBe(false);
    expect(starRing.onClick!(s, e, { x: e.cx, y: e.cy })).toBe(false);
    expect(starRing.onDrag!(s, e, { x: e.cx + 600, y: e.cy })).toBe(false);
    expect(s.layers[0].angle).toBeCloseTo(90);
});

it('measures star gaps along the orbit and merges overlapping and wraparound gaps', () => {
    const s = restorePattern(starRing); Object.assign(s, { a: 100, b: 100, tilt: 0 });
    s.layers = [{ ...s.layers[0], angle: 0, gap: 20 }];
    const paths = () => renderPattern(starRing, s).marks.filter(mark => mark.kind === 'path' && mark.style.stroke);
    expect(paths()).toHaveLength(1);
    expect(paths()[0]).toMatchObject({ d: expect.stringContaining('M1099.5 1009.983') });
    s.layers.push({ ...s.layers[0], angle: 1 });
    expect(paths()).toHaveLength(1);
    s.layers[0].gap = 700;
    expect(paths()).toHaveLength(0);
    s.layers.forEach((star: PatternState) => star.gap = 0);
    expect(paths()).toHaveLength(1);
});

it('spaces arrays by angle or cumulative arc length and clamps shrinking items and radii', () => {
    const s = restorePattern(ringArray); Object.assign(s, { count: 4, ringRadius: 100, itemSize: 5, startAngle: 0, radiusOffset: 0, gradient: true, gradColorA: '#ff0000', gradColorB: '#0000ff' });
    const marks = () => renderPattern(ringArray, s).marks;
    expect(marks()).toHaveLength(4);
    expect(marks()[0]).toMatchObject({ style: { fill: 'rgba(255,0,0,1)' } });
    expect(marks()[3]).toMatchObject({ style: { fill: 'rgba(0,0,255,1)' } });
    s.gradColorB = '#0000ff00';
    expect(marks()[3]).toMatchObject({ style: { fill: 'rgba(0,0,255,0)' } });
    edit(ringArray, s, 'stepMode', 'angle'); expect(s.fixedStep).toBe(90);
    edit(ringArray, s, 'stepMode', 'spacing'); expect(s.spacing).toBe(157);
    Object.assign(s, { shape: 'circle', count: 3, radiusOffset: 100, spacing: Math.PI * 50 });
    expect(marks()[0]).toMatchObject({ d: expect.stringContaining('M1105 1000') });
    expect(marks()[1]).toMatchObject({ d: expect.stringContaining('M1005 1200') });
    expect(marks()[2]).toMatchObject({ d: expect.stringContaining('M792.868 1212.132') });
    Object.assign(s, { count: 300, radiusOffset: -10, sizeOffset: -2 });
    expect(renderPattern(ringArray, s).toSvg()).not.toMatch(/NaN|Infinity/);
    s.count = 1;
    expect(marks()).toHaveLength(1);
});

it('preserves custom image proportions, rotation and alpha in raster and vector output', async () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('Path2D', Path2D); vi.stubGlobal('DOMMatrix', DOMMatrix);
    const source = createCanvas(40, 20), ctx = source.getContext('2d');
    ctx.fillStyle = '#ff000080'; ctx.fillRect(0, 0, 20, 20);
    ctx.fillStyle = '#0000ff'; ctx.fillRect(20, 0, 20, 20);
    const image = await loadImage(source.toDataURL('image/png')) as unknown as HTMLImageElement;
    // The production image loader supplies HTMLImageElement.src as a data URL.
    Object.defineProperty(image, 'src', { value: source.toDataURL('image/png') });
    for (const generator of [ringArray, starRing]) {
        const s = restorePattern(generator);
        if (generator === ringArray) Object.assign(s, { count: 2, __customShapeImg: image, rotateMode: 'fixed', itemAngle: 90 });
        else { s.__shapeImageImg = image; s.layers.forEach((star: PatternState) => Object.assign(star, { rotMode: 'manual', rotation: 90 })); }
        const drawing = renderPattern(generator, s), svg = drawing.toSvg();
        expect(svg.match(/data:image/g)).toHaveLength(1);
        expect(svg).toContain('rotate(90');
        const uses = drawing.marks.filter(mark => mark.kind === 'image');
        expect(uses.length).toBeGreaterThan(1);
        for (const mark of uses) if (mark.kind === 'image') expect(mark.width / mark.height).toBe(2);
        const raster = drawing.toCanvas(.25).getContext('2d')!.getImageData(0, 0, 500, 500).data;
        let transparent = 0, translucent = 0, opaque = 0;
        for (let i = 3; i < raster.length; i += 4) {
            if (!raster[i]) transparent++; else if (raster[i] < 255) translucent++; else opaque++;
        }
        expect(transparent).toBeGreaterThan(0); expect(translucent).toBeGreaterThan(0); expect(opaque).toBeGreaterThan(0);
    }
});
