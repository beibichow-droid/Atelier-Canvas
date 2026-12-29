import { expect, it } from 'vitest';
import { CANVAS_BG_GLOW_DARK, CANVAS_BG_GLOW_LIGHT } from '../CanvasBackground';

it('keeps atmosphere glow as stacked radial washes, not a solid fill', () => {
    expect(CANVAS_BG_GLOW_DARK).toContain('radial-gradient');
    expect(CANVAS_BG_GLOW_DARK).toContain('transparent');
    expect(CANVAS_BG_GLOW_LIGHT).toContain('radial-gradient');
    expect(CANVAS_BG_GLOW_LIGHT).not.toBe(CANVAS_BG_GLOW_DARK);
});
