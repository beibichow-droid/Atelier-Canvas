import { describe, expect, it } from 'vitest';
import {
    buildCssFilterString,
    extractSvgDimensions,
    hitTestSvgLayersAtPoint,
    moveSvgLayerInVisualList,
    reorderSvgLayer,
    sanitizeSvgMarkup,
    serializeSceneToSvg,
} from './svgEditorEngine';
import { DEFAULT_SVG_FILTERS, type SvgLayerNode } from './svgEditorTypes';

function makeNode(partial: Partial<SvgLayerNode> & { id: string; name: string; kind: SvgLayerNode['kind'] }): SvgLayerNode {
    return {
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        filters: { ...DEFAULT_SVG_FILTERS },
        ...partial,
    };
}

describe('svgEditorEngine', () => {
    it('sanitizes markdown fences, scripts, event handlers, and javascript URIs', () => {
        const dirty = '```svg\n<svg viewBox="0 0 800 600"><script>alert(1)</script><rect onclick="evil()" fill="red" /><a href="javascript:alert(2)">x</a></svg>\n```';
        const clean = sanitizeSvgMarkup(dirty);
        expect(clean).toContain('<svg viewBox="0 0 800 600">');
        expect(clean).not.toContain('<script');
        expect(clean).not.toContain('onclick');
        expect(clean).not.toContain('javascript:');
        expect(extractSvgDimensions(clean)).toEqual({ width: 800, height: 600 });
    });

    it('serializes mixed image/rect/circle/text layers into standalone SVG', () => {
        const layers: SvgLayerNode[] = [
            makeNode({ id: '1', name: '底图', kind: 'image', width: 1024, height: 1280, imageUrl: 'data:image/png;base64,abc' }),
            makeNode({ id: '2', name: '卡片', kind: 'rect', x: 40, y: 60, width: 300, height: 120, rx: 16, fill: '#112233' }),
            makeNode({ id: '3', name: '主标题', kind: 'text', x: 50, y: 80, width: 400, height: 80, text: 'DESERT WAVES', fontSize: 56, fill: '#ffffff', rotation: 15 }),
        ];
        const svg = serializeSceneToSvg(1024, 1280, layers);
        expect(svg).toContain('viewBox="0 0 1024 1280"');
        expect(svg).toContain('<image href="data:image/png;base64,abc"');
        expect(svg).toContain('<rect x="40" y="60" width="300" height="120" rx="16" fill="#112233"');
        expect(svg).toContain('DESERT WAVES');
        expect(svg).toContain('rotate(15 ');
    });

    it('builds CSS filter strings cleanly', () => {
        expect(buildCssFilterString({ ...DEFAULT_SVG_FILTERS })).toBe('none');
        expect(buildCssFilterString({ brightness: 120, contrast: 100, saturate: 80, blur: 4 })).toBe('brightness(120%) saturate(80%) blur(4px)');
    });

    it('supports PS-style visual drag reorder and front/back commands', () => {
        const list = [
            makeNode({ id: 'bg', name: '背景', kind: 'rect' }),
            makeNode({ id: 'mid', name: '中景', kind: 'circle' }),
            makeNode({ id: 'top', name: '标题', kind: 'text' }),
        ];
        expect(moveSvgLayerInVisualList(list, 'bg', 'top', 'above').map((l) => l.id)).toEqual(['mid', 'top', 'bg']);
        expect(reorderSvgLayer(list, 'top', 'back').map((l) => l.id)).toEqual(['top', 'bg', 'mid']);
    });

    it('hit-tests top visible layers and skips hidden layers', () => {
        const bg = makeNode({ id: 'bg', name: '背景', kind: 'rect', x: 0, y: 0, width: 500, height: 500 });
        const hiddenTop = makeNode({ id: 'hid', name: '隐藏', kind: 'rect', x: 0, y: 0, width: 500, height: 500, visible: false });
        const box = makeNode({ id: 'box', name: '按钮', kind: 'rect', x: 100, y: 100, width: 100, height: 100 });
        expect(hitTestSvgLayersAtPoint([bg, box, hiddenTop], 150, 150)?.id).toBe('box');
        expect(hitTestSvgLayersAtPoint([bg, box, hiddenTop], 20, 20)?.id).toBe('bg');
    });
});
