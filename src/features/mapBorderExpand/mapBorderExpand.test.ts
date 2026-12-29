import { describe, expect, it } from 'vitest';
import {
    analyzeRegionCoverage,
    applyLivePatchFeather,
    boundsFromPoints,
    buildMapBorderPrompt,
    buildRegionGuideAndMask,
    buildSeamlessPatchPixels,
    computeNeighborhoodWindow,
    computeRegionContextWindow,
    computeSurroundingFallbackCrops,
    expandCanvasState,
    fitRegionRequestFrame,
    formatPhysicalSizeCm,
    normalizeOutOfBoundsRegion,
    parseLlmRegionSuggestions,
    parseMapBorderDraft,
    parseMapVisualProfile,
    parseSmartRefCrops,
    pointInPolygon,
    readImageDpi,
    sampleBoundaryColorAnchors,
    shiftRegionsAndPatches,
    simplifyFreehandPoints,
    writePngDpi,
    type MapBorderCanvasState,
    type MapBorderRegion,
} from './mapBorderExpand';

function makeMinimalPng(): Uint8Array {
    // Minimal valid PNG header + IHDR + IEND for chunk manipulation tests
    return new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
        0x00, 0x00, 0x00, 0x0d, // IHDR length = 13
        0x49, 0x48, 0x44, 0x52, // IHDR
        0x00, 0x00, 0x00, 0x01, // width = 1
        0x00, 0x00, 0x00, 0x01, // height = 1
        0x08, 0x06, 0x00, 0x00, 0x00, // 8-bit RGBA
        0x1f, 0x15, 0xc4, 0x89, // CRC
        0x00, 0x00, 0x00, 0x00, // IEND length = 0
        0x49, 0x45, 0x4e, 0x44, // IEND
        0xae, 0x42, 0x60, 0x82, // CRC
    ]);
}

describe('mapBorderExpand domain logic', () => {
    it('writes and reads PNG pHYs DPI metadata accurately', () => {
        const base = makeMinimalPng();
        expect(readImageDpi(base.buffer as ArrayBuffer)).toBeNull();

        const with300 = writePngDpi(base, 300);
        const buf = new ArrayBuffer(with300.byteLength);
        new Uint8Array(buf).set(with300);
        expect(readImageDpi(buf)).toBe(300);

        // Overwriting existing pHYs updates cleanly without duplicating
        const with96 = writePngDpi(with300, 96);
        const buf96 = new ArrayBuffer(with96.byteLength);
        new Uint8Array(buf96).set(with96);
        expect(readImageDpi(buf96)).toBe(96);
        expect(with96.byteLength).toBe(with300.byteLength);
    });

    it('reads JPEG JFIF APP0 DPI metadata', () => {
        const jpeg = new Uint8Array([
            0xff, 0xd8, // SOI
            0xff, 0xe0, // APP0
            0x00, 0x10, // length = 16
            0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
            0x01, 0x01, // version
            0x01, // units = DPI
            0x00, 0x96, // Xdensity = 150
            0x00, 0x96, // Ydensity = 150
            0x00, 0x00, // thumb
            0xff, 0xd9, // EOI
        ]);
        expect(readImageDpi(jpeg.buffer as ArrayBuffer)).toBe(150);
    });

    it('formats physical cm size from pixels and DPI', () => {
        expect(formatPhysicalSizeCm(300, 300)).toBe('2.5');
        expect(formatPhysicalSizeCm(720, 72)).toBe('25.4');
    });

    it('expands canvas bounds and shifts existing regions & patches symmetrically', () => {
        const canvas: MapBorderCanvasState = {
            width: 1000,
            height: 800,
            baseX: 0,
            baseY: 0,
            baseWidth: 1000,
            baseHeight: 800,
            dpi: 72,
            dpiSource: 'default',
            gridSnap: 0,
        };
        const expanded = expandCanvasState(canvas, { top: 256, left: 128, right: 64, bottom: 0 });
        expect(expanded.error).toBe('');
        expect(expanded.canvas.width).toBe(1192);
        expect(expanded.canvas.height).toBe(1056);
        expect(expanded.canvas.baseX).toBe(128);
        expect(expanded.canvas.baseY).toBe(256);

        const region: MapBorderRegion = {
            id: 'r1',
            label: '选区 #1',
            x: 100,
            y: 100,
            width: 200,
            height: 150,
            prompt: '',
            featherPx: 24,
            contextPx: 128,
            colorMatch: true,
            lockPixels: true,
        };
        const shifted = shiftRegionsAndPatches([region], [], expanded.shiftX, expanded.shiftY, expanded.canvas.width, expanded.canvas.height);
        expect(shifted.regions[0].x).toBe(228);
        expect(shifted.regions[0].y).toBe(356);
        expect(shifted.regions[0].width).toBe(200);
        expect(shifted.regions[0].height).toBe(150);

        // Large high-res game maps (e.g. 6000x4000 -> 7024x5024) are allowed up to 16384x16384
        const largeCanvas: MapBorderCanvasState = {
            ...canvas,
            width: 6000,
            height: 4000,
            baseWidth: 6000,
            baseHeight: 4000,
        };
        const expandedLarge = expandCanvasState(largeCanvas, { top: 512, bottom: 512, left: 512, right: 512 });
        expect(expandedLarge.error).toBe('');
        expect(expandedLarge.canvas.width).toBe(7024);
        expect(expandedLarge.canvas.height).toBe(5024);
    });

    it('computes context window and closest supported aspect frame', () => {
        const { window, localRegion } = computeRegionContextWindow(
            { x: 50, y: 60, width: 300, height: 200 },
            1000,
            800,
            100,
        );
        expect(window).toEqual({ x: 0, y: 0, width: 450, height: 360 });
        expect(localRegion).toEqual({ x: 50, y: 60, width: 300, height: 200 });

        const frame = fitRegionRequestFrame(450, 360, ['1:1', '4:3', '16:9', '3:4'], 1024);
        expect(frame.ratio).toBe('4:3');
        expect(frame.drawW).toBeGreaterThan(0);
        expect(frame.drawH).toBeGreaterThan(0);
    });

    it('detects inpaint vs hybrid vs outpaint coverage accurately', () => {
        const w = 100;
        const h = 100;
        const pixels = new Uint8ClampedArray(w * h * 4);
        // Fill right half (x >= 50) opaque
        for (let y = 0; y < h; y++) {
            for (let x = 50; x < w; x++) {
                const i = (y * w + x) * 4;
                pixels[i] = 120;
                pixels[i + 1] = 180;
                pixels[i + 2] = 90;
                pixels[i + 3] = 255;
            }
        }
        expect(analyzeRegionCoverage(pixels, w, h, { x: 60, y: 10, width: 30, height: 30 }).mode).toBe('inpaint');
        expect(analyzeRegionCoverage(pixels, w, h, { x: 0, y: 10, width: 40, height: 30 }).mode).toBe('outpaint');
        expect(analyzeRegionCoverage(pixels, w, h, { x: 30, y: 10, width: 40, height: 30 }).mode).toBe('hybrid');
    });

    it('feathers overlapping edges while keeping outpaint transparent regions solid and color-matched', () => {
        const w = 80;
        const h = 80;
        const base = new Uint8ClampedArray(w * h * 4);
        // Base has opaque blue sea on right side x >= 40
        for (let y = 0; y < h; y++) {
            for (let x = 40; x < w; x++) {
                const idx = (y * w + x) * 4;
                base[idx] = 40;
                base[idx + 1] = 120;
                base[idx + 2] = 200;
                base[idx + 3] = 255;
            }
        }
        // Generated window is slightly brighter by +20 across all channels
        const gen = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < gen.length; i += 4) {
            gen[i] = 60;
            gen[i + 1] = 140;
            gen[i + 2] = 220;
            gen[i + 3] = 255;
        }
        const region = { x: 20, y: 20, width: 40, height: 40 };
        const { patchPixels } = buildSeamlessPatchPixels({
            basePixels: base,
            canvasW: w,
            canvasH: h,
            generatedWindowPixels: gen,
            windowRect: { x: 0, y: 0, width: w, height: h },
            localRegion: region,
            featherPx: 10,
            colorMatch: true,
        });
        expect(patchPixels.length).toBe(40 * 40 * 4);
        // Left outpaint pixel inside region (x=2, y=20 -> canvas x=22, empty in base) stays fully opaque
        const leftOutpaintIdx = (20 * 40 + 2) * 4;
        expect(patchPixels[leftOutpaintIdx + 3]).toBe(255);
        // Color match nudged R channel back toward base (40) from gen (60)
        expect(patchPixels[leftOutpaintIdx]).toBeLessThan(60);
        // Rightmost overlapping edge pixel (x=39, y=20 -> canvas x=59, opaque in base) is feathered down near 0
        const rightEdgeIdx = (20 * 40 + 39) * 4;
        expect(patchPixels[rightEdgeIdx + 3]).toBeLessThan(64);
    });

    it('builds dual-format mask and parses LLM structured region suggestions', () => {
        const { mask, guide } = buildRegionGuideAndMask(10, 10, { x: 2, y: 2, width: 4, height: 4 }, true);
        const insideIdx = (3 * 10 + 3) * 4;
        const outsideIdx = (0 * 10 + 0) * 4;
        expect(mask[insideIdx]).toBe(255);
        expect(mask[insideIdx + 3]).toBe(0); // OpenAI alpha=0 edit
        expect(mask[outsideIdx]).toBe(0);
        expect(mask[outsideIdx + 3]).toBe(255);
        expect(guide[insideIdx + 3]).toBeGreaterThan(0);

        const llmReply = `建议延续海岛与卡通云层边框。
\`\`\`json
{
  "styleLock": "45度等距卡通手绘SLG游戏海岛风格",
  "suggestions": [
    { "regionIndex": 1, "regionLabel": "选区 #1", "prompt": "延展深蓝海面与蓬松手绘白云边框" },
    { "regionIndex": 2, "regionLabel": "选区 #2", "prompt": "补充一座带木栈道与棕榈树的小礁石岛" }
  ]
}
\`\`\``;
        const suggestions = parseLlmRegionSuggestions(llmReply);
        expect(suggestions).toHaveLength(2);
        expect(suggestions[0].styleLock).toContain('SLG');
        expect(suggestions[1].regionIndex).toBe(2);
        expect(suggestions[1].prompt).toContain('礁石岛');
    });

    it('parses draft defaults and builds complete map border prompts', () => {
        const draft = parseMapBorderDraft(null);
        expect(draft.view).toBe('isometric');
        expect(draft.dpi).toBe(72);

        const prompt = buildMapBorderPrompt({
            region: {
                id: 'r1',
                label: '选区 #1',
                x: 0,
                y: 0,
                width: 512,
                height: 384,
                prompt: '扩展海浪与云层边框',
                featherPx: 28,
                contextPx: 160,
                colorMatch: true,
                lockPixels: true,
            },
            coverage: { totalPixels: 100, existingPixels: 40, emptyPixels: 60, emptyRatio: 0.6, mode: 'hybrid' },
            view: 'isometric',
            borderPreset: 'cloud-ocean',
            styleLock: '明亮手绘卡通SLG海岛',
            hasGlobalStyleRef: true,
            canvas: {
                width: 1408,
                height: 1052,
                baseX: 256,
                baseY: 256,
                baseWidth: 1152,
                baseHeight: 796,
                dpi: 150,
                dpiSource: 'file',
                gridSnap: 0,
            },
        });
        expect(prompt).toContain('512 × 384 px');
        expect(prompt).toContain('150 DPI');
        expect(prompt).toContain('扩展海浪与云层边框');
    });

    it('auto-computes canvas expansion when dragging a region box outside map edges', () => {
        const canvas: MapBorderCanvasState = {
            width: 1000,
            height: 800,
            baseX: 0,
            baseY: 0,
            baseWidth: 1000,
            baseHeight: 800,
            dpi: 72,
            dpiSource: 'default',
            gridSnap: 0,
        };
        // Dragging a box 120px past the top edge and 300px past the right edge
        const result = normalizeOutOfBoundsRegion({ x: 800, y: -120, width: 500, height: 400 }, canvas);
        expect(result.needsExpand).toBe(true);
        expect(result.expandDelta).toEqual({ top: 120, right: 300, bottom: 0, left: 0 });
        expect(result.normalizedRect).toEqual({ x: 800, y: 0, width: 500, height: 400 });

        // Inside-bounds box requires no expansion
        const inside = normalizeOutOfBoundsRegion({ x: 100, y: 100, width: 200, height: 200 }, canvas);
        expect(inside.needsExpand).toBe(false);
    });

    it('parses AI visual profile (angle, composition, color palette) and injects it into generation prompt', () => {
        const reply = `\`\`\`json
{
  "angle": "45° 等距斜俯视",
  "angleRule": "严格保持 45° 等距轴测投影，无透视消失点",
  "composition": "海岛居中、Q版微缩建筑紧凑分布",
  "colorPalette": "左上暖阳直射、高饱和明亮蓝海与暖黄沙滩",
  "artStyle": "2.5D 休闲卡通手绘 SLG 风格",
  "borderStyle": "外缘以深蓝水波与蓬松卡通白云自然收边",
  "styleLock": "45度等距手绘SLG风格，明亮暖阳高饱和色板"
}
\`\`\``;
        const profile = parseMapVisualProfile(reply);
        expect(profile).not.toBeNull();
        expect(profile!.angle).toBe('45° 等距斜俯视');
        expect(profile!.colorPalette).toContain('暖阳');

        const prompt = buildMapBorderPrompt({
            region: {
                id: 'r2',
                label: '选区 #1',
                x: 0,
                y: 0,
                width: 400,
                height: 300,
                prompt: '新增一座小码头',
                featherPx: 24,
                contextPx: 160,
                colorMatch: true,
                lockPixels: true,
            },
            coverage: { totalPixels: 100, existingPixels: 50, emptyPixels: 50, emptyRatio: 0.5, mode: 'hybrid' },
            view: 'topdown',
            borderPreset: 'seamless-continue',
            styleLock: '',
            visualProfile: profile,
            hasGlobalStyleRef: true,
            canvas: {
                width: 1200,
                height: 900,
                baseX: 0,
                baseY: 0,
                baseWidth: 1000,
                baseHeight: 800,
                dpi: 72,
                dpiSource: 'default',
                gridSnap: 0,
            },
        });
        expect(prompt).toContain('45° 等距斜俯视');
        expect(prompt).toContain('左上暖阳直射');
        expect(prompt).toContain('蓬松卡通白云');
    });

    it('supports freeform pen/lasso polygons: bounds, simplification, out-of-bounds expansion, and pixel-strict masking', () => {
        // Triangle covering bottom-right half of a 40x40 box
        const tri = [
            { x: 10, y: 50 },
            { x: 50, y: 10 },
            { x: 50, y: 50 },
        ];
        expect(boundsFromPoints(tri)).toEqual({ x: 10, y: 10, width: 40, height: 40 });
        expect(pointInPolygon(45, 45, tri)).toBe(true);
        expect(pointInPolygon(15, 15, tri)).toBe(false);

        // Freehand simplification removes collinear intermediate points cleanly
        const dense = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 20, y: 1 },
            { x: 40, y: 0 },
            { x: 40, y: 40 },
            { x: 0, y: 40 },
        ];
        const simplified = simplifyFreehandPoints(dense, 4);
        expect(simplified.length).toBeLessThan(dense.length);
        expect(simplified.length).toBeGreaterThanOrEqual(4);

        // Out-of-bounds polygon auto-expands canvas and shifts vertices cleanly
        const canvas: MapBorderCanvasState = {
            width: 100,
            height: 100,
            baseX: 0,
            baseY: 0,
            baseWidth: 100,
            baseHeight: 100,
            dpi: 72,
            dpiSource: 'default',
            gridSnap: 0,
        };
        const polyOut = normalizeOutOfBoundsRegion(
            boundsFromPoints([
                { x: -20, y: 20 },
                { x: 30, y: 20 },
                { x: 30, y: 120 },
            ]),
            canvas,
            [
                { x: -20, y: 20 },
                { x: 30, y: 20 },
                { x: 30, y: 120 },
            ],
        );
        expect(polyOut.needsExpand).toBe(true);
        expect(polyOut.expandDelta).toEqual({ top: 0, right: 0, bottom: 20, left: 20 });
        expect(polyOut.normalizedPoints![0]).toEqual({ x: 0, y: 20 });

        // Polygon mask + seamless patch keeps pixels OUTSIDE the polygon 100% transparent (untouched!)
        const w = 60;
        const h = 60;
        const base = new Uint8ClampedArray(w * h * 4).fill(255);
        const gen = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < gen.length; i += 4) {
            gen[i] = 10;
            gen[i + 1] = 200;
            gen[i + 2] = 240;
            gen[i + 3] = 255;
        }
        const { mask } = buildRegionGuideAndMask(w, h, { x: 10, y: 10, width: 40, height: 40 }, false, tri);
        // Inside triangle (45,45) is white (255); outside triangle top-left corner of bbox (12,12) is black (0)
        expect(mask[(45 * w + 45) * 4]).toBe(255);
        expect(mask[(12 * w + 12) * 4]).toBe(0);

        const { patchPixels } = buildSeamlessPatchPixels({
            basePixels: base,
            canvasW: w,
            canvasH: h,
            generatedWindowPixels: gen,
            windowRect: { x: 0, y: 0, width: w, height: h },
            localRegion: { x: 10, y: 10, width: 40, height: 40 },
            localPolygon: tri,
            featherPx: 8,
            colorMatch: false,
        });
        // Pixel (2, 2) in patch = (12, 12) in window -> OUTSIDE triangle -> strictly alpha 0!
        expect(patchPixels[(2 * 40 + 2) * 4 + 3]).toBe(0);
        // Deep inside triangle (30, 30) in patch = (40, 40) in window -> solid!
        expect(patchPixels[(30 * 40 + 30) * 4 + 3]).toBeGreaterThan(200);
    });

    it('samples boundary Hex colors, parses LLM smart ref crops, and re-feathers patches live post-generation', () => {
        // 1. Boundary color anchor sampling around region (20..40, 20..40) inside 60x60 deep cobalt sea
        const w = 60;
        const h = 60;
        const base = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < base.length; i += 4) {
            base[i] = 29;
            base[i + 1] = 117;
            base[i + 2] = 181;
            base[i + 3] = 255;
        }
        const anchors = sampleBoundaryColorAnchors(base, w, h, { x: 20, y: 20, width: 20, height: 20 });
        expect(anchors).toContain('#1D75B5');

        // 2. Parse LLM smart reference crops
        const smartText = `\`\`\`json
{
  "refs": [
    { "label": "原图深蓝海水", "reason": "锁定海面蓝色", "bbox": { "x": 0.7, "y": 0.6, "width": 0.18, "height": 0.18 } },
    { "label": "原图海蚀礁石", "reason": "锁定岩石折面风格", "bbox": { "x": 0.55, "y": 0.4, "width": 0.14, "height": 0.15 } }
  ]
}
\`\`\``;
        const crops = parseSmartRefCrops(smartText);
        expect(crops).toHaveLength(2);
        expect(crops[0].label).toBe('原图深蓝海水');
        expect(crops[1].bbox.x).toBeCloseTo(0.55);

        // 3. Live post-generation feathering adjusts edge alpha from crisp (0px) to wide soft (16px)
        const raw = new Uint8ClampedArray(40 * 40 * 4);
        for (let i = 0; i < raw.length; i += 4) {
            raw[i] = 200;
            raw[i + 1] = 180;
            raw[i + 2] = 120;
            raw[i + 3] = 255;
        }
        const crisp = applyLivePatchFeather({ rawPatchPixels: raw, width: 40, height: 40, featherPx: 0 });
        const soft = applyLivePatchFeather({ rawPatchPixels: raw, width: 40, height: 40, featherPx: 16 });
        const edgeIdx = (20 * 40 + 2) * 4;
        expect(crisp[edgeIdx + 3]).toBe(255);
        expect(soft[edgeIdx + 3]).toBeLessThan(80);
    });

    it('extracts structured JSON prompt for direct region insertion and expands @1/@2 reference tags for API', () => {
        const reply = `分析完成：
\`\`\`json
{
  "visualProfile": {
    "angle": "2.5D 等距斜俯视",
    "colorPalette": "湛蓝海水与暖黄沙滩"
  },
  "styleLock": "2.5D休闲SLG卡通手绘",
  "suggestions": [
    {
      "regionIndex": 1,
      "regionLabel": "选区 #1",
      "prompt": "在沙滩中央放置 @1 造型的石质雕像，旁边点缀 @2 样式的礁石"
    }
  ]
}
\`\`\``;
        const suggestions = parseLlmRegionSuggestions(reply);
        expect(suggestions).toHaveLength(1);
        expect(suggestions[0].jsonPrompt).toBeTruthy();
        const parsedJson = JSON.parse(suggestions[0].jsonPrompt!);
        expect(parsedJson.visualProfile.angle).toBe('2.5D 等距斜俯视');
        expect(parsedJson.prompt).toContain('@1');

        const apiPrompt = buildMapBorderPrompt({
            region: {
                id: 'r1',
                label: '选区 #1',
                x: 0,
                y: 0,
                width: 400,
                height: 300,
                prompt: suggestions[0].jsonPrompt!,
                featherPx: 24,
                contextPx: 160,
                colorMatch: true,
                lockPixels: true,
            },
            coverage: { totalPixels: 100, existingPixels: 100, emptyPixels: 0, emptyRatio: 0, mode: 'inpaint' },
            view: 'isometric',
            borderPreset: 'seamless-continue',
            styleLock: '',
            hasGlobalStyleRef: true,
            smartRefLabels: ['原图深蓝海水'],
            userRefCount: 2,
            canvas: {
                width: 1000,
                height: 800,
                baseX: 0,
                baseY: 0,
                baseWidth: 1000,
                baseHeight: 800,
                dpi: 72,
                dpiSource: 'default',
                gridSnap: 0,
            },
        });
        // Image 1=window, 2=guide, 3=global map, 4=smart ref 1, 5=smart ref 2 -> user @1 is 6th, @2 is 7th
        expect(apiPrompt).toContain('@1/@图片1 对应第 5 张输入图');
        expect(apiPrompt).toContain('参考图1（第5张输入图）');
        expect(apiPrompt).toContain('参考图2（第6张输入图）');
    });

    it('computes zoomed neighborhood window and deterministic surrounding fallback crops for seamless edge blending', () => {
        const region = { x: 400, y: 300, width: 300, height: 200 };
        const neighbor = computeNeighborhoodWindow(region, 2000, 1500);
        expect(neighbor.x).toBeLessThan(region.x);
        expect(neighbor.y).toBeLessThan(region.y);
        expect(neighbor.width).toBeGreaterThan(region.width * 2);

        const fallbacks = computeSurroundingFallbackCrops(region, 2000, 1500);
        expect(fallbacks.length).toBeGreaterThanOrEqual(2);
        // Every fallback crop must lie strictly outside the editable region interior
        for (const fb of fallbacks) {
            const overlapsInterior =
                fb.rect.x < region.x + region.width &&
                fb.rect.x + fb.rect.width > region.x &&
                fb.rect.y < region.y + region.height &&
                fb.rect.y + fb.rect.height > region.y;
            expect(overlapsInterior).toBe(false);
        }

        // Multiple individual surrounding reference labels shift user @1 index accurately
        const multiPrompt = buildMapBorderPrompt({
            region: {
                id: 'r3',
                label: '选区 #1',
                ...region,
                prompt: '放入 @1 雕像',
                featherPx: 24,
                contextPx: 160,
                colorMatch: true,
                lockPixels: true,
            },
            coverage: { totalPixels: 100, existingPixels: 100, emptyPixels: 0, emptyRatio: 0, mode: 'inpaint' },
            view: 'isometric',
            borderPreset: 'seamless-continue',
            styleLock: '',
            hasGlobalStyleRef: true,
            smartRefLabels: ['左侧深蓝海域', '右侧崖壁礁石'],
            userRefCount: 1,
            canvas: {
                width: 2000,
                height: 1500,
                baseX: 0,
                baseY: 0,
                baseWidth: 2000,
                baseHeight: 1500,
                dpi: 72,
                dpiSource: 'default',
                gridSnap: 0,
            },
        });
        // 1=window, 2=guide, 3=global, 4=smart1, 5=smart2 -> user @1 is 6th
        expect(multiPrompt).toContain('第 4 张为从选区紧邻周围直接裁取的真实环境图「左侧深蓝海域」');
        expect(multiPrompt).toContain('第 5 张为从选区紧邻周围直接裁取的真实环境图「右侧崖壁礁石」');
        expect(multiPrompt).toContain('参考图1（第6张输入图）');
        expect(multiPrompt).toContain('严禁沿着紫红选区边界硬生生画一圈封闭石堤');
    });
});
