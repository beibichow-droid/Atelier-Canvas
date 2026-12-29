import { describe, expect, it } from 'vitest';
import {
    CANVAS_NODE_HOVER_CHROME_ATTR,
    writeCanvasNodeHoverChrome,
} from '../canvasNodeHoverChrome';

function fakeEl() {
    const attrs = new Map<string, string>();
    return {
        getAttribute: (name: string) => attrs.get(name) ?? null,
        setAttribute: (name: string, value: string) => {
            attrs.set(name, value);
        },
        removeAttribute: (name: string) => {
            attrs.delete(name);
        },
        hasAttribute: (name: string) => attrs.has(name),
    } as unknown as HTMLElement;
}

describe('writeCanvasNodeHoverChrome', () => {
    it('toggles the hover chrome attribute without redundant writes', () => {
        const el = fakeEl();
        expect(writeCanvasNodeHoverChrome(el, true)).toBe(true);
        expect(el.getAttribute(CANVAS_NODE_HOVER_CHROME_ATTR)).toBe('true');
        expect(writeCanvasNodeHoverChrome(el, true)).toBe(false);
        expect(writeCanvasNodeHoverChrome(el, false)).toBe(true);
        expect(el.hasAttribute(CANVAS_NODE_HOVER_CHROME_ATTR)).toBe(false);
        expect(writeCanvasNodeHoverChrome(null, true)).toBe(false);
    });
});
