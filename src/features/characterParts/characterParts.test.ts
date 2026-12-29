import { describe, expect, it } from 'vitest';
import { alphaBounds, cutCharacter, fitPartOutlines, mergePartGroups, parsePartPlan, partGroups, partPlanPrompt, REMAINDER, restorePartFill, sanitizePolygon, type CharacterPart, type CutLayer, type Point } from './characterParts';
import { applyPartFill, extendNarrowPart, partGuideMarker } from './characterPartsFill';
import { movePartControl, nearestPartEdge, partControlIndices } from './characterPartControls';

const parts: CharacterPart[] = [
    { id: 'body', name: '腹部', parent: null, pivot: [500, 500], polygon: [[125, 125], [875, 125], [875, 875], [125, 875]], detail: '' },
    { id: 'paw', name: '前爪', parent: 'body', pivot: [500, 375], polygon: [[500, 375], [750, 375], [750, 625], [500, 625]], detail: '' },
];
const color = (data: Uint8ClampedArray, index: number) => [...data.subarray(index * 4, index * 4 + 4)];
const origin = (l: CutLayer, x: number, y: number) => (y - l.y) * l.width + x - l.x;
function character() {
    const data = new Uint8ClampedArray(8 * 8 * 4);
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 6; x++) data.set(x >= 4 && x < 6 && y >= 3 && y < 5 ? [180, 90, 20, 255] : [30, 60, 90, 255], (8 * y + x) * 4);
    data.set([1, 2, 3, 128], (3 * 8) * 4);
    return data;
}
describe('角色拆件', () => {
    it('keeps dense boundary pixels while only exposing distinct corners to drag', () => {
        const dense: Point[] = [[100, 100], [900, 100], ...Array.from({ length: 40 }, (_, i): Point => [900, 110 + 18 * i]), [900, 900], [100, 900]];
        const part = { ...parts[0], polygon: dense };
        const controls = partControlIndices(part, 350, 729);
        expect(controls).toEqual([0, 1, 42, 43]);
        const moved = movePartControl(part, controls, 1, [950, 100]);
        expect(moved.polygon).toHaveLength(44);
        expect(moved.polygon[2][0]).toBeGreaterThan(900);
        expect(moved.polygon[42]).toEqual([900, 900]);
        expect(partControlIndices(moved, 350, 729)).toEqual(controls);
        expect(part.polygon).toEqual(dense);
    });

    it('projects a click onto the closing edge in source image pixels', () => {
        const edge = nearestPartEdge(parts[0].polygon, [145, 380], 100, 900);
        expect(edge).toMatchObject({ index: 3, point: [125, 380], distance: 2 });
    });

    it('follows protruding hair tips and their notches while preserving a detached accessory and an opaque occlusion', () => {
        const w = 128, h = 112, data = new Uint8ClampedArray(w * h * 4);
        const norm = (poly: Point[]): Point[] => poly.map(([x, y]) => [1000 * x / w, 1000 * y / h]);
        function inside(poly: Point[], x: number, y: number) {
            let hit = false;
            for (let i = 0; i < poly.length; i++) {
                const a = poly[i], b = poly[(i + 1) % poly.length];
                if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) hit = !hit;
            }
            return hit;
        }
        const ink: Point[] = [[17,35],[38,37],[31,20],[49,30],[65,10],[59,29],[84,16],[77,29],[106,32],[106,87],[32,92],[21,63]];
        const guess = norm([[17,35],[37,34],[51,28],[65,22],[80,23],[106,32],[106,87],[32,92],[21,63]]);
        const crown = norm([[58,2],[74,2],[74,6],[58,6]]), fringe = norm([[78,37],[97,37],[97,46],[78,46]]);
        const plan = [{ ...parts[0], polygon: guess }, { ...parts[1], polygon: fringe }, { ...parts[1], id: 'crown', polygon: crown }];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            if (inside(ink, x + .5, y + .5)) data.set([46,34,31,255], (y * w + x) * 4);
            if ((x >= 58 && x < 74 && y >= 2 && y < 6) || (x >= 78 && x < 97 && y >= 37 && y < 46)) data.set([228,172,66,255], (y * w + x) * 4);
        }
        const fitted = fitPartOutlines(plan, { width: w, height: h, data });
        const head = fitted[0].polygon.map(([x, y]): Point => [x * w / 1000, y * h / 1000]);
        expect(inside(head, 62.5, 15.5)).toBe(true);
        expect(inside(head, 34.5, 25.5)).toBe(true);
        expect(inside(ink, 64.5, 22.5)).toBe(false);
        expect(inside(head, 64.5, 22.5)).toBe(false);
        expect(inside(head, 65.5, 4.5)).toBe(false);
        expect(inside(head, 87.5, 42.5)).toBe(true);
        expect(head.length).toBeLessThanOrEqual(96);
        expect(parsePartPlan(JSON.stringify({ parts: fitted }))).toHaveLength(3);
        const cuts = cutCharacter(w, h, data, fitted, partGroups(fitted));
        const cut = cuts.find(l => l.id === parts[0].id)!;
        expect(color(cut.rgba, origin(cut, 62, 15))).toEqual([46,34,31,255]);
        expect(cut.hidden[origin(cut, 87, 42)]).toBe(1);

        const image = { width: w, height: h, data };
        const local = fitPartOutlines(plan, image, plan[0].id);
        expect(local[0].occlusionPolygon).toBe(guess);
        expect(local[1]).toBe(plan[1]);
        expect(fitPartOutlines(local, image, plan[0].id)).toEqual(local);
        const legacy = (ps: CharacterPart[]) => cutCharacter(w, h, data, ps, partGroups(ps), [plan[0].id]).find(l => l.id === plan[0].id)!.legacy!;
        const { x, y, width, height } = legacy(plan);
        expect(legacy(local)).toMatchObject({ x, y, width, height });
    });

    it('keeps a manually trimmed transparent silhouette through fitting and cutting', () => {
        const w = 40, h = 40, data = new Uint8ClampedArray(w * h * 4);
        for (let y = 6; y < 34; y++) for (let x = 5; x < 32; x++) data.set([18,30,46,255], (y * w + x) * 4);
        const part = { ...parts[0], manualOutline: true, polygon: [[250,150],[800,150],[800,850],[250,850]] as Point[] };
        expect(fitPartOutlines([part], { width: w, height: h, data })[0]).toBe(part);
        const cuts = cutCharacter(w, h, data, [part], partGroups([part]));
        expect(cuts.find(l => l.id === part.id)?.x).toBe(10);
        expect(cuts.find(l => l.id === REMAINDER)).toMatchObject({ x: 5, width: 5 });
    });

    it('accepts structured contours and rejects truncated plans, boxes, duplicate IDs and cyclic bones', () => {
        expect(parsePartPlan('```json\n' + JSON.stringify({ parts }) + '\n```')).toEqual(parts);
        for (const values of [[parts[0], parts[0]], [{ ...parts[0], parent: 'paw' }, parts[1]], [{ ...parts[0], polygon: [] }], [{ ...parts[0], pivot: [-1, 30] }]]) {
            expect(() => parsePartPlan(JSON.stringify({ parts: values }))).toThrow();
        }
        expect(() => parsePartPlan('{"parts":[')).toThrow();
    });
    it('reconstructs every visible RGBA pixel from cropped layers and preserves the thin semi-transparent outline', () => {
        const rgba = character(), cuts = cutCharacter(8, 8, rgba, parts, partGroups(parts)), assembled = new Uint8ClampedArray(rgba.length);
        expect(cuts.map(l => l.id)).toEqual(['body', 'paw']);
        for (const l of cuts) for (let y = 0; y < l.height; y++) for (let x = 0; x < l.width; x++) {
            const p = y * l.width + x, i = (y + l.y) * 8 + x + l.x;
            if (l.rgba[p * 4 + 3]) { expect(assembled[i * 4 + 3]).toBe(0); assembled.set(l.rgba.subarray(p * 4, p * 4 + 4), i * 4); }
        }
        expect(assembled).toEqual(rgba);
        expect(cuts[0]).toMatchObject({ x: 0, y: 1, width: 7, height: 6, missing: 4 });
        expect(cuts[1]).toMatchObject({ x: 4, y: 3, width: 2, height: 2, missing: 0 });
        expect(alphaBounds(cuts[1].rgba, 2, 2)).toEqual({ x: 0, y: 0, width: 2, height: 2 });
    });
    it('limits new paint to occlusion pixels and rejects a model returning the guide or empty output', () => {
        const rgba = character(); rgba[(3 * 8 + 4) * 4 + 3] = 128;
        const [body] = cutCharacter(8, 8, rgba, parts, partGroups(parts));
        expect(body.missing).toBe(3);
        const generated = body.rgba.slice();
        for (let p = 0; p < body.hidden.length; p++) if (body.hidden[p]) generated.set([50, 60, 70, 255], p * 4);
        const filled = applyPartFill(body, generated);
        for (let p = 0; p < body.hidden.length; p++) expect(color(filled, p)).toEqual(body.hidden[p] ? [50, 60, 70, 255] : color(body.rgba, p));
        expect(color(filled, origin(body, 4, 3))[3]).toBe(0);
        expect(body.rgba).not.toEqual(filled);
        for (let p = 0; p < body.hidden.length; p++) if (body.hidden[p]) generated.set([255, 0, 255, 255], p * 4);
        expect(() => applyPartFill(body, generated)).toThrow();
        expect(() => applyPartFill(body, new Uint8ClampedArray(generated.length))).toThrow();
    });
    it('keeps excluded foreground out of other layers, suppresses internal holes in merges and isolates an opaque background', () => {
        const rgba = character();
        for (let p = 0; p < 64; p++) if (!rgba[p * 4 + 3]) rgba.set([255, 255, 255, 255], p * 4);
        const groups = partGroups(parts); groups[1].enabled = false;
        const [plate, body] = cutCharacter(8, 8, rgba, parts, groups);
        expect(plate.id).toBe(REMAINDER); expect(body.missing).toBe(4);
        expect(color(body.rgba, origin(body, 4, 3))[3]).toBe(0);
        expect(color(plate.rgba, origin(plate, 4, 3))[3]).toBe(0);
        const merged = mergePartGroups(groups, 'paw', 'body');
        const joined = cutCharacter(8, 8, rgba, parts, merged)[1];
        expect(joined.missing).toBe(0); expect(color(joined.rgba, origin(joined, 4, 3))).toEqual([180, 90, 20, 255]);
    });
    it('keeps the transparent exterior of a tapered fill, while rejecting an unchanged crop, disconnected paint and an interior hole', () => {
        const w = 40, h = 32, rgba = new Uint8ClampedArray(w * h * 4), hidden = new Uint8Array(w * h);
        for (let y = 3; y < 29; y++) for (let x = 3; x < 36; x++) {
            if (x < 13) rgba.set([64, 40, 110, 255], (y * w + x) * 4);
            else hidden[y * w + x] = 1;
        }
        const layer: CutLayer = { id: 'wing', x: 0, y: 0, width: w, height: h, rgba, hidden, missing: hidden.reduce((a, b) => a + b, 0) };
        const next = rgba.slice();
        for (let y = 5; y < 27; y++) for (let x = 13; x < 32 - Math.abs(y - 16); x++) next.set([90, 55, 165, 255], (y * w + x) * 4);
        next.set([140, 65, 195, 91], (16 * w + 32) * 4);
        expect(applyPartFill(layer, next)).toEqual(next);
        expect(() => applyPartFill(layer, rgba)).toThrow();
        const island = rgba.slice(); for (let y = 9; y < 23; y++) for (let x = 17; x < 30; x++) island.set([80, 45, 140, 255], (y * w + x) * 4);
        expect(() => applyPartFill(layer, island)).toThrow();
        const hole = next.slice(); for (let y = 12; y < 20; y++) for (let x = 17; x < 22; x++) hole.fill(0, (y * w + x) * 4, (y * w + x + 1) * 4);
        expect(() => applyPartFill(layer, hole)).toThrow();
    });
    it('can extend real magenta linework without mistaking it for the guide', () => {
        const [cut] = cutCharacter(8, 8, character(), parts, partGroups(parts));
        for (let p = 0; p < cut.hidden.length; p++) if (cut.rgba[p * 4 + 3]) cut.rgba.set([255, 0, 255], p * 4);
        const marker = partGuideMarker(cut.rgba), gen = cut.rgba.slice();
        expect(marker).not.toEqual([255, 0, 255]);
        for (let p = 0; p < cut.hidden.length; p++) if (cut.hidden[p]) gen.set([255, 0, 255, 255], p * 4);
        expect(applyPartFill(cut, gen, marker)).toEqual(gen);
    });
    it('keeps a returned gray guide background out of a hole in a dark part', () => {
        const [cut] = cutCharacter(8, 8, character(), parts, partGroups(parts));
        const pad = 4, width = cut.width + pad * 2, height = cut.height + pad * 2;
        const generated = new Uint8ClampedArray(width * height * 4);
        for (let p = 0; p < width * height; p++) generated.set([238, 238, 238, 255], p * 4);
        for (let p = 0; p < cut.hidden.length; p++) if (cut.rgba[p * 4 + 3]) {
            const target = (Math.floor(p / cut.width) + pad) * width + p % cut.width + pad;
            generated.set(cut.rgba.subarray(p * 4, p * 4 + 4), target * 4);
        }
        expect(() => applyPartFill(cut, generated, null, pad)).toThrow();
    });
    it('continues a narrow cel along its axis with the original ink, while leaving wide, detached and textured gaps to the model', () => {
        const width = 92, height = 20, rgba = new Uint8ClampedArray(width * height * 4);
        const hidden = new Uint8Array(width * height);
        for (let y = 4; y < 16; y++) for (let x = 4; x < 86; x++) {
            const p = y * width + x;
            if (x >= 80) hidden[p] = 1;
            else rgba.set(y < 6 ? [153, 48, 93, 255] : y >= 14 ? [20, 10, 28, 255] : [103, 85, 219, 255], p * 4);
        }
        const cut: CutLayer = { id: 'tip', x: 0, y: 0, width, height, rgba, hidden, missing: 72 };
        const result = extendNarrowPart(cut)!;
        for (const y of [4, 10, 15]) expect(color(result, y * width + 83)).toEqual(color(rgba, y * width + 70));
        for (let p = 0; p < hidden.length; p++) if (!hidden[p]) expect(color(result, p)).toEqual(color(rgba, p));
        const detached = hidden.slice(); detached[width - 1] = 1;
        expect(extendNarrowPart({ ...cut, hidden: detached, missing: 73 })).toBeNull();
        const textured = rgba.slice();
        for (let i = 0; i < textured.length; i += 4) if (textured[i + 3]) textured.set([i % 251, i % 239, i % 233], i);
        expect(extendNarrowPart({ ...cut, rgba: textured })).toBeNull();
        const [body] = cutCharacter(8, 8, character(), parts, partGroups(parts));
        expect(extendNarrowPart(body)).toBeNull();
    });
    it('fits an overlapping outline to its black and colored outer ink, preserving source colors and alpha', () => {
        const w = 80, h = 64, data = new Uint8ClampedArray(w * h * 4);
        for (let y = 4; y < 60; y++) for (let x = 4; x < 64; x++) data.set([110, 165, 210, 255], (y * w + x) * 4);
        for (let y = 12; y < 52; y++) for (let x = 18; x < 42; x++) {
            const ink = y < 32 ? [12, 12, 14] : [90 + y, 22 + y, 139 - y];
            data.set([...(x >= 38 ? ink : [225, 170, 145]), x === 41 ? 172 : 255], (y * w + x) * 4);
        }
        const point = (x: number, y: number): Point => [x * 1000 / w, y * 1000 / h];
        const body = { ...parts[0], polygon: [point(4, 4), point(64, 4), point(64, 60), point(4, 60)] };
        const arm = { ...parts[1], polygon: [point(18, 12), point(38, 12), point(38, 22), point(38, 40), point(38, 52), point(18, 52)] };
        const fitted = fitPartOutlines([body, arm], { width: w, height: h, data });
        const [, front] = cutCharacter(w, h, data, fitted, partGroups(fitted)).filter(l => l.id !== REMAINDER);
        for (const y of [22, 35, 40, 45]) {
            expect(color(front.rgba, origin(front, 41, y))).toEqual(color(data, y * w + 41));
            if (42 < front.x + front.width) expect(color(front.rgba, origin(front, 42, y))[3]).toBe(0);
        }
        expect(fitted[1].pivot).toEqual(arm.pivot);
        expect(arm.polygon[2]).toEqual(point(38, 22));
    });
    it.each([
        { ink: [15, 12, 19], backing: [225, 130, 172] },
        { ink: [245, 232, 143], backing: [42, 51, 95] },
    ])('keeps the outer stroke on a limb across a same-color junction with ink $ink', ({ ink, backing }) => {
        const width = 300, height = 170, data = new Uint8ClampedArray(width * height * 4);
        for (let y = 6; y < 164; y++) for (let x = 6; x < 294; x++) {
            const crossing = y >= 79 && y < 87;
            let pigment = crossing ? ink : backing;
            if (x >= 90 && x < 168 && y >= 22 && y < 148) {
                const rim = x < 96 || x >= 162 || y < 28 || y >= 142;
                pigment = !rim ? [191, 177, 212] : y < 100 ? ink : [72 + y, 44, 142];
            }
            data.set([...pigment, 255], (y * width + x) * 4);
        }
        const rect = (l: number, t: number, r: number, b: number): Point[] => [[l, t], [r, t], [r, b], [l, b]].map(([x, y]) => [x * 1000 / width, y * 1000 / height]);
        const plan = [{ ...parts[0], polygon: rect(6, 6, 294, 164) }, { ...parts[1], polygon: rect(87, 22, 172, 148) }];
        const cuts = cutCharacter(width, height, data, plan, partGroups(plan));
        const front = cuts.find(c => c.id === 'paw')!, back = cuts.find(c => c.id === 'body')!;
        const sample = (c: CutLayer, x: number, y: number) => x < c.x || x >= c.x + c.width || y < c.y || y >= c.y + c.height ? [0, 0, 0, 0] : color(c.rgba, origin(c, x, y));
        for (const y of [42, 80, 85, 96, 116, 132]) {
            for (const x of [88, 89, 168, 170]) {
                expect(sample(front, x, y)[3], `stray at ${x},${y}`).toBe(0);
                expect(sample(back, x, y)).toEqual(color(data, y * width + x));
            }
            for (const x of [90, 96, 161, 167]) expect(sample(front, x, y)).toEqual(color(data, y * width + x));
        }
        const manual = [plan[0], { ...plan[1], manualOutline: true }];
        const edited = cutCharacter(width, height, data, manual, partGroups(manual)).find(c => c.id === 'paw')!;
        expect(sample(edited, 88, 42)).toEqual(color(data, 42 * width + 88));
    });
    it('restores an offset legacy fill without bringing its old visible fringe back into the layer', () => {
        const rgba = new Uint8ClampedArray(6 * 4), hidden = Uint8Array.from([0, 1, 1, 1, 0, 0]);
        rgba.set([19, 16, 23, 255], 0); rgba.set([194, 64, 110, 132], 16);
        const cut: CutLayer = { x: 31, y: 9, width: 6, height: 1, id: 'paw', rgba, hidden, missing: 3 };
        const saved = new Uint8ClampedArray(9 * 4);
        for (let p = 0; p < 9; p++) saved.set([241, 150, 211, 255], p * 4);
        saved.set([194, 64, 110, 255], 5 * 4); // x=34 was previously occluded.
        const placed = { x: 29, y: 9, width: 9, height: 1, overlap: Uint8Array.from([0, 0, 0, 1, 0, 0]) };
        const restored = restorePartFill(cut, saved, placed);
        expect(color(restored, 3)).toEqual([194, 64, 110, 255]);
        for (const p of [0, 4, 5]) expect(color(restored, p)).toEqual(color(rgba, p));
        for (const p of [1, 2]) {
            expect(color(restored, p)[3]).toBe(255);
            expect(color(restored, p)).not.toEqual([241, 150, 211, 255]);
        }
    });
    it('adds Spine joint overlap fill regions around child pivots when enabled', () => {
        const w = 64, h = 64, data = new Uint8ClampedArray(w * h * 4);
        for (let y = 12; y < 52; y++) for (let x = 12; x < 32; x++) data.set([40, 80, 120, 255], (y * w + x) * 4);
        for (let y = 20; y < 44; y++) for (let x = 32; x < 54; x++) data.set([200, 140, 90, 255], (y * w + x) * 4);
        const norm = (x: number, y: number): Point => [x * 1000 / w, y * 1000 / h];
        const rig: CharacterPart[] = [
            { id: 'body', name: '躯干', parent: null, pivot: norm(22, 32), polygon: [norm(12, 12), norm(32, 12), norm(32, 52), norm(12, 52)], detail: '', manualOutline: true },
            { id: 'armR', name: '右上臂', parent: 'body', pivot: norm(32, 32), polygon: [norm(32, 20), norm(54, 20), norm(54, 44), norm(32, 44)], detail: '', manualOutline: true },
        ];
        const plain = cutCharacter(w, h, data, rig, partGroups(rig));
        const armPlain = plain.find(c => c.id === 'armR')!;
        expect(armPlain.missing).toBe(0);
        expect(armPlain.jointOverlap).toBeUndefined();

        const withJoint = cutCharacter(w, h, data, rig, partGroups(rig), [], { jointOverlap: true });
        const armJoint = withJoint.find(c => c.id === 'armR')!;
        const bodyJoint = withJoint.find(c => c.id === 'body')!;
        expect(bodyJoint.jointOverlap).toBeUndefined();
        expect(armJoint.jointOverlap).toBe(true);
        expect(armJoint.missing).toBeGreaterThan(0);
        // Bounds should expand leftward into the parent body around pivot (x=32).
        expect(armJoint.x).toBeLessThan(armPlain.x);
    });
    it('injects Spine rigging templates into partPlanPrompt while keeping auto mode intact', () => {
        expect(partPlanPrompt('尾巴单独摆动', false, 'auto')).not.toContain('Spine 标准人形拆件规范');
        expect(partPlanPrompt('', false, 'spine_human')).toContain('Spine 标准人形拆件规范');
        expect(partPlanPrompt('', false, 'spine_detailed')).toContain('hair_front');
        expect(partPlanPrompt('', false, 'spine_chibi')).toContain('Q版/像素风');
    });
    it('untangles self-intersecting bowtie polygons and removes razor-thin hairpin spikes', () => {
        // Bowtie (figure-8) crossing edges: [100,100]->[300,300] crosses [300,100]->[100,300]
        const bowtie: Point[] = [[100, 100], [300, 300], [300, 100], [100, 300]];
        const untangled = sanitizePolygon(bowtie);
        expect(untangled).toHaveLength(4);
        // After 2-opt untangling, the polygon forms a clean square with area 40000 (200x200).
        let area2 = 0;
        for (let i = 0; i < untangled.length; i++) {
            const a = untangled[i], b = untangled[(i + 1) % untangled.length];
            area2 += a[0] * b[1] - b[0] * a[1];
        }
        expect(Math.abs(area2) / 2).toBe(40000);

        // Razor-thin non-crossing hairpin spike protruding from top edge should be pruned
        const spiky: Point[] = [[100, 100], [200, 100], [200.5, 130], [201, 100], [300, 100], [300, 300], [100, 300]];
        const cleaned = sanitizePolygon(spiky);
        expect(cleaned.length).toBeLessThan(spiky.length);
    });
});
