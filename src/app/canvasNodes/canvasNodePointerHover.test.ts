import { afterEach, expect, it, vi } from 'vitest';
import { canvasVideoNodeIdFromPoint, canvasVideoNodeIdFromTarget } from './canvasNodePointerHover';
class Hit {
    id = '';
    constructor(public node: Hit | null = null, public type = '', public nodeId = '') {}
    closest(selector: string) { return selector === '.node-wrapper' ? this.node : null; }
    getAttribute(key: string) { return key === 'data-node-type' ? this.type : this.nodeId; }
}
afterEach(() => vi.unstubAllGlobals());
function fixture() {
    const node = new Hit(null, 'gen-video', 'video'); node.node = node;
    const media = new Hit(node), overlay = new Hit();
    const canvas = { getBoundingClientRect: () => ({ left: 60, top: 35, right: 900, bottom: 700 }), contains: (el: unknown) => el === node || el === media };
    const hit = vi.fn(() => [media, node]);
    vi.stubGlobal('Element', Hit);
    vi.stubGlobal('document', { getElementById: () => canvas, elementsFromPoint: hit });
    return { node, media, overlay, hit };
}
it('respects the inset viewport and hits video content', () => {
    const f = fixture(); expect(canvasVideoNodeIdFromPoint(30, 200)).toBe(null); expect(f.hit).not.toHaveBeenCalled();
    expect(canvasVideoNodeIdFromPoint(300, 200)).toBe('video');
});
it('does not hover videos through menus or sidebars', () => {
    const f = fixture(); f.hit.mockReturnValue([f.overlay, f.media, f.node]); expect(canvasVideoNodeIdFromPoint(300, 200)).toBe(null);
});
it('reads the event target without a second hit test', () => {
    const f = fixture();
    expect(canvasVideoNodeIdFromTarget(f.media)).toBe('video');
    expect(canvasVideoNodeIdFromTarget(f.overlay)).toBe(null);
    expect(f.hit).not.toHaveBeenCalled();
});
it('ignores the probe pool but not foreground non-video nodes', () => {
    const f = fixture(); const probe = new Hit(); probe.id='canvas-probe-media-pool';
    f.hit.mockReturnValue([probe, f.media]); expect(canvasVideoNodeIdFromPoint(300, 200)).toBe('video');
    f.node.type='gen-image'; expect(canvasVideoNodeIdFromPoint(300, 200)).toBe(null);
});
