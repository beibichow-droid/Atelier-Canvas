import { describe, expect, it } from 'vitest';
import { createSurface, generators } from './engine';
import { patternTools } from './patternCatalog';
import { changePatternField, patternAction, patternEnvironment, patternExportScales, patternSize, renderPattern, restorePattern, serializePattern, sizeForRatio } from './patternRuntime';

describe('pattern toolbox integration', () => {
    it('starts transparent and retains explicit backdrop and brush preferences in existing drafts', () => {
        for (const generator of generators) {
            expect(restorePattern(generator).__transparent).toBe(true);
            const state = restorePattern(generator, JSON.stringify({ __transparent: false, __background: '#456789', __brushSize: 180 }));
            expect(restorePattern(generator, serializePattern(state))).toMatchObject({ __transparent: false, __background: '#456789', __brushSize: 180 });
            expect(restorePattern(generator, '{"__brushSize":999}').__brushSize).toBe(400);
            expect(restorePattern(generator, '{"__brushSize":null}').__brushSize).toBe(64);
        }
    });

    it.each(['halftone-dots', 'dot-matrix'])('%s sweeps only dot centers inside the brush and restores without resetting parameters', id => {
        const generator = generators.find(item => item.meta.id === id)!;
        const state = restorePattern(generator);
        Object.assign(state, { spacing: 20, pattern: 'grid', layout: 'grid', __mode: 'erase', __brushSize: 40, dotColor: '#ed1234', __background: '#123456', __view: { x: 20, y: 40, zoom: 2 } });
        const environment = patternEnvironment(generator, state);
        const point = id === 'halftone-dots' ? { x: 400, y: 400 } : { x: environment.cx, y: environment.cy };
        const key = (dx: number, dy = 0) => id === 'halftone-dots' ? `${point.y / 20 + dy}_${point.x / 20 + dx}` : `${dx}_${dy}`;
        const missing = () => id === 'halftone-dots' ? state.__hidden as Set<string> : state.__hidden.get('finite_grid') as Set<string>;
        const before = renderPattern(generator, state).toSvg();
        const settings = { size: state.__size, view: state.__view, color: state.dotColor, background: state.__background, brush: state.__brushSize };
        expect(generator.onDrag!(state, environment, point)).toBe(true);
        expect(missing().has(key(0))).toBe(true);
        expect(missing().has(key(1))).toBe(true);
        expect(missing().has(key(1, 1))).toBe(false);
        expect(generator.onDrag!(state, environment, point)).toBe(false);
        generator.onDrag!(state, environment, { x: point.x + 100, y: point.y });
        for (let col = 0; col <= 5; col++) expect(missing().has(key(col))).toBe(true);
        expect(serializePattern(state)).not.toContain('__brushPoint');
        generator.onDragEnd!(state);
        generator.onDrag!(state, environment, { x: point.x + 240, y: point.y });
        expect(missing().has(key(9))).toBe(false);
        generator.onDragEnd!(state);
        generator.onDrag!(state, { ...environment, mode: 'paint' }, point);
        expect(missing().has(key(0))).toBe(false);
        expect(missing().has(key(5))).toBe(true);
        const restored = restorePattern(generator, serializePattern(state));
        expect(renderPattern(generator, restored).toSvg()).not.toBe(before);
        patternAction(generator, restored, 'restoreErased');
        expect(renderPattern(generator, restored).toSvg()).toBe(before);
        expect({ size: restored.__size, view: restored.__view, color: restored.dotColor, background: restored.__background, brush: restored.__brushSize }).toEqual(settings);
        patternAction(generator, restored, 'restoreErased');
        expect(renderPattern(generator, restored).toSvg()).toBe(before);
    });

    it('uses custom artboard dimensions for every tool, hit testing and restored vector export', () => {
        for (const generator of generators) {
            const state = restorePattern(generator);
            state.__size = { width: 1200, height: 1600 };
            const environment = patternEnvironment(generator, state);
            expect(environment).toMatchObject({ width: 1200, height: 1600, cx: 600, cy: 800 });
            const output = renderPattern(generator, state).toSvg();
            expect(output).toContain('viewBox="0 0 1200 1600"');
            expect(output).not.toMatch(/NaN|Infinity|undefined/);
            const restored = restorePattern(generator, serializePattern(state));
            expect(patternSize(generator, restored)).toEqual(state.__size);
            expect(renderPattern(generator, restored).toSvg(), generator.meta.id).toBe(output);
            // Changing size must invalidate geometry cached by contour / grid renderers.
            state.__size = { width: 1600, height: 1200 };
            const resized = renderPattern(generator, state).toSvg();
            expect(resized).toBe(renderPattern(generator, restorePattern(generator, serializePattern(state))).toSvg());
        }
    });

    it('bounds persisted dimensions and PNG allocation while keeping the requested aspect ratio', () => {
        const generator = generators[0];
        for (const dimensions of [{ width: 0, height: 200 }, { width: 90000, height: 200 }, { width: null, height: 300 }]) {
            expect(patternSize(generator, restorePattern(generator, JSON.stringify({ __size: dimensions })))).toEqual(generator.meta.designSize);
        }
        expect(sizeForRatio({ width: 2000, height: 2000 }, '16:9')).toEqual({ width: 2000, height: 1125 });
        expect(sizeForRatio({ width: 2000, height: 1125 }, '9:16')).toEqual({ width: 1125, height: 2000 });
        expect(patternExportScales({ width: 4096, height: 4096 })).toEqual([1]);
        expect(patternExportScales({ width: 1920, height: 1080 })).toEqual([1, 2, 3]);
        const restored = restorePattern(generator, JSON.stringify({ __size: { width: 4096, height: 4096 }, __exportScale: 3 }));
        expect(restored.__exportScale).toBe(1);
    });

    it('opens every catalog tool and keeps vector output stable across draft restoration', () => {
        expect(patternTools.map(tool => tool.id)).toEqual(generators.map(generator => generator.meta.id));
        for (const generator of generators) {
            const state = restorePattern(generator);
            const svg = renderPattern(generator, state).toSvg();
            expect(svg, generator.meta.id).toContain('<path');
            expect(svg).not.toMatch(/NaN|Infinity|undefined/);
            expect(renderPattern(generator, state).toSvg(), generator.meta.id).toBe(svg);
            expect(renderPattern(generator, restorePattern(generator, serializePattern(state))).toSvg(), generator.meta.id).toBe(svg);
        }
    });

    it('retains painted cells and erased dots when leaving and restoring each tool', () => {
        for (const id of ['polygon-grid', 'dot-matrix', 'halftone-dots']) {
            const generator = generators.find(item => item.meta.id === id)!;
            const state = restorePattern(generator);
            const before = renderPattern(generator, state).toSvg();
            const environment = patternEnvironment(generator, state);
            generator.onClick!(state, environment, { x: environment.cx, y: environment.cy });
            const after = renderPattern(generator, state).toSvg();
            expect(after, id).not.toBe(before);
            const restored = restorePattern(generator, serializePattern(state));
            expect(renderPattern(generator, restored).toSvg(), id).toBe(after);
        }
    });

    it('uses one-based HUD controls without changing the wrong arc, and ends each drag independently', () => {
        const generator = generators.find(item => item.meta.id === 'hud-lines')!;
        const state = restorePattern(generator);
        const fields = generator.groups.flatMap(group => group.fields);
        changePatternField(generator, state, fields.find(field => field.key === 'selected')!, 1);
        const secondRadius = state.layers[1].radius;
        changePatternField(generator, state, fields.find(field => field.key === 'radius')!, 700);
        expect(state.layers[0].radius).toBe(700);
        expect(state.layers[1].radius).toBe(secondRadius);
        const env = patternEnvironment(generator, state);
        generator.onDrag!(state, env, { x: 10, y: 10 });
        generator.onDrag!(state, env, { x: 20, y: 20 });
        generator.onDragEnd!(state);
        const x = state.layers[0].offsetX;
        generator.onDrag!(state, env, { x: 900, y: 900 });
        generator.onDrag!(state, env, { x: 905, y: 900 });
        expect(state.layers[0].offsetX).toBe(x + 5);
    });

    it('retains HUD layers and contour overrides without persisting transient caches or image bytes', () => {
        const hud = generators.find(item => item.meta.id === 'hud-lines')!;
        const state = restorePattern(hud);
        patternAction(hud, state, 'addArc');
        expect(restorePattern(hud, serializePattern(state)).layers).toHaveLength(state.layers.length);
        patternAction(hud, state, 'deleteAll');
        expect(restorePattern(hud, serializePattern(state)).layers).toHaveLength(0);
        const contour = generators.find(item => item.meta.id === 'contour')!;
        const terrain = restorePattern(contour);
        terrain.lineStyles = { 2: { lineColor: '#ffffff' } };
        terrain.hiddenLevels = [3, 4];
        const restored = restorePattern(contour, serializePattern(terrain));
        expect(restored.lineStyles).toEqual(terrain.lineStyles);
        expect(restored.hiddenLevels).toEqual([3, 4]);
        const json = serializePattern({ image: 'data:image/png;base64,AAAA', __imageRefs: { image: 'content-id' }, __sample: { data: [1, 2] } });
        expect(json).toBe('{"__imageRefs":{"image":"content-id"}}');
    });

    it('uses the same transparent or solid background for vector and raster surfaces', () => {
        for (const generator of generators) {
            const state = restorePattern(generator);
            state.__transparent = true;
            state.__background = '#123456';
            const transparent = renderPattern(generator, state);
            expect(transparent.background).toBeNull();
            expect(transparent.toSvg()).not.toContain('fill="#123456"');
            state.__transparent = false;
            const solid = renderPattern(generator, state);
            expect(solid.background).toBe('#123456');
            expect(solid.toSvg()).toContain('fill="#123456"');
        }
    });

    it('rejects nonfinite parameters, clamps numeric controls and falls back from damaged JSON', () => {
        const generator = generators[0];
        const state = restorePattern(generator, '{broken');
        const count = generator.groups[0].fields[0];
        changePatternField(generator, state, count, 99999);
        expect(state.count).toBe(100);
        changePatternField(generator, state, count, NaN);
        expect(state.count).toBe(100);
        expect(restorePattern(generator, '{"count":-5}').count).toBe(1);
    });

    it('edits and restores only the selected contour layer, with bounded reusable texture fills', () => {
        const generator = generators.find(item => item.meta.id === 'contour')!;
        const state = restorePattern(generator);
        state.__selected = 3;
        const field = generator.groups.flatMap(group => group.fields).find(field => field.key === 'lineColor')!;
        changePatternField(generator, state, field, '#abcdef');
        expect(state.lineColor).toBe('#697570');
        expect(state.lineStyles[3].lineColor).toBe('#abcdef');
        state.lineStyles[3].fillType = 'dots';
        const svg = renderPattern(generator, state).toSvg();
        expect(svg).toContain('<pattern');
        expect(svg.length).toBeLessThan(2_000_000);
        const restored = restorePattern(generator, serializePattern(state));
        expect(restored.__selected).toBe(3);
        expect(renderPattern(generator, restored).toSvg()).toBe(svg);
        patternAction(generator, restored, 'contour:deleteLine');
        expect(restored.hiddenLevels).toContain(3);
    });

    it('keeps erase strokes idempotent and starts a fresh gesture after pointer release', () => {
        for (const id of ['halftone-dots', 'dot-matrix', 'polygon-grid']) {
            const generator = generators.find(item => item.meta.id === id)!;
            const state = restorePattern(generator); state.__mode = 'erase';
            const env = patternEnvironment(generator, state), point = { x: env.cx, y: env.cy };
            renderPattern(generator, state);
            generator.onDrag!(state, env, point);
            const first = serializePattern(state);
            generator.onDrag!(state, env, point);
            expect(serializePattern(state)).toBe(first);
            generator.onDragEnd!(state);
            state.__mode = 'paint';
            generator.onDrag!(state, patternEnvironment(generator, state), point);
            expect(serializePattern(state)).not.toBe(first);
        }
    });

    it('draws the five added pattern tools and keeps square-grid and ray edits', () => {
        for (const id of ['normal-shape', 'nested-polygons', 'globe-sphere', 'square-grid', 'rays']) {
            const generator = generators.find(item => item.meta.id === id)!;
            const svg = renderPattern(generator, restorePattern(generator)).toSvg();
            expect(svg, id).toContain('<path');
            expect(svg, id).not.toMatch(/NaN|Infinity/);
        }
        const grid = generators.find(item => item.meta.id === 'square-grid')!;
        const gridState = restorePattern(grid);
        const before = renderPattern(grid, gridState).toSvg();
        const env = patternEnvironment(grid, gridState);
        expect(grid.onClick!(gridState, env, { x: env.cx, y: env.cy })).toBe(true);
        expect(renderPattern(grid, restorePattern(grid, serializePattern(gridState))).toSvg()).not.toBe(before);
        const burst = generators.find(item => item.meta.id === 'rays')!;
        const rays = restorePattern(burst);
        const original = renderPattern(burst, rays).toSvg();
        const point = { x: patternEnvironment(burst, rays).cx, y: patternEnvironment(burst, rays).cy - 500 };
        expect(burst.onClick!(rays, patternEnvironment(burst, rays), point)).toBe(true);
        expect(renderPattern(burst, rays).toSvg()).not.toBe(original);
        patternAction(burst, rays, 'restoreErased');
        expect(renderPattern(burst, rays).toSvg()).toBe(original);
        const nested = generators.find(item => item.meta.id === 'nested-polygons')!;
        const rings = restorePattern(nested);
        rings.layers = 3;
        expect(renderPattern(nested, rings).toSvg().split('<path').length - 1).toBe(3);
    });

    it('embeds an uploaded shape only once even when hundreds of dots use it', () => {
        const drawing = createSurface({ width: 1024, height: 1024 });
        const image = { src: 'data:image/png;base64,AAAA', naturalWidth: 10, naturalHeight: 10 } as HTMLImageElement;
        for (let i = 0; i < 400; i++) drawing.image(image, i, i, 10, 10);
        const svg = drawing.toSvg();
        expect(svg.match(/data:image/g)).toHaveLength(1);
        expect(svg.match(/<use /g)).toHaveLength(400);
    });
});
