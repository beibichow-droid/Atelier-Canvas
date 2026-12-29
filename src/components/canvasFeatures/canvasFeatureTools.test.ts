import { expect, it } from 'vitest';
import { CANVAS_TOOL_NAV_ITEMS, CANVAS_TOOL_PAGE_TITLES, isCanvasToolNavId, visibleCanvasToolNavItems } from './canvasFeatureTools';

it('gives each former tool card its own canvas page', () => {
    expect(CANVAS_TOOL_NAV_ITEMS.map((item) => item.id)).toEqual([
        'platform',
        'media',
        'pet',
        'jimeng',
        'codex',
        'openai',
        'superRes',
        'cache',
    ]);
    for (const item of CANVAS_TOOL_NAV_ITEMS) {
        expect(CANVAS_TOOL_PAGE_TITLES[item.id].length).toBeGreaterThan(0);
    }
    const visible = visibleCanvasToolNavItems().map((item) => item.id);
    expect(visible).toEqual(['platform', 'media', 'pet', 'jimeng', 'codex', 'openai', 'superRes', 'cache']);
    expect(isCanvasToolNavId('platform')).toBe(true);
    expect(isCanvasToolNavId('connection')).toBe(false);
});
