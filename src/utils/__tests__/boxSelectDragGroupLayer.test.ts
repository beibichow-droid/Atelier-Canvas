import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    beginBoxSelectDragGroupLayer,
    ensureBoxSelectDragGroupLayerMembers,
    endBoxSelectDragGroupLayer,
    getBoxSelectDragGroupAnchor,
    isBoxSelectDragGroupLayerActive,
    setBoxSelectDragGroupLayerDelta,
    shouldFreezeBoxSelectDragGroupAnchor,
    BOX_SELECT_GROUP_LAYER_MIN_COUNT,
    shouldUseBoxSelectDragGroupLayer,
} from '../boxSelectDragGroupLayer';

type FakeNode = {
    nodeType: number;
    parentNode: FakeNode | null;
    parentElement: FakeEl | null;
    nextSibling: FakeNode | null;
    isConnected: boolean;
    childNodes: FakeNode[];
};

type FakeEl = FakeNode & {
    style: { transform: string; willChange: string; cssText: string };
    classList: { add: (c: string) => void; remove: (c: string) => void };
    className: string;
    children: FakeEl[];
    attributes: Map<string, string>;
    setAttribute: (name: string, value: string) => void;
    hasAttribute: (name: string) => boolean;
    getAttribute: (name: string) => string | null;
    appendChild: (child: FakeNode) => FakeNode;
    insertBefore: (child: FakeNode, ref: FakeNode | null) => FakeNode;
    remove: () => void;
    querySelector: (sel: string) => FakeEl | null;
};

function createEl(tag = 'div'): FakeEl {
    const attributes = new Map<string, string>();
    const classSet = new Set<string>();
    const el: FakeEl = {
        nodeType: 1,
        parentNode: null,
        parentElement: null,
        nextSibling: null,
        isConnected: true,
        childNodes: [],
        children: [],
        className: '',
        style: { transform: '', willChange: '', cssText: '' },
        attributes,
        classList: {
            add: (c) => classSet.add(c),
            remove: (c) => classSet.delete(c),
        },
        setAttribute: (name, value) => {
            attributes.set(name, value);
        },
        hasAttribute: (name) => attributes.has(name),
        getAttribute: (name) => attributes.get(name) ?? null,
        appendChild(child) {
            if (child.parentNode) {
                const prevParent = child.parentNode as FakeEl;
                prevParent.childNodes = prevParent.childNodes.filter((n) => n !== child);
                prevParent.children = prevParent.children.filter((n) => n !== child);
            }
            child.parentNode = el;
            child.parentElement = el;
            child.nextSibling = null;
            if (el.childNodes.length > 0) {
                el.childNodes[el.childNodes.length - 1].nextSibling = child;
            }
            el.childNodes.push(child);
            if ((child as FakeEl).nodeType === 1) {
                el.children.push(child as FakeEl);
            }
            return child;
        },
        insertBefore(child, ref) {
            if (!ref) return el.appendChild(child);
            if (child.parentNode) {
                const prevParent = child.parentNode as FakeEl;
                prevParent.childNodes = prevParent.childNodes.filter((n) => n !== child);
                prevParent.children = prevParent.children.filter((n) => n !== child);
            }
            const idx = el.childNodes.indexOf(ref);
            child.parentNode = el;
            child.parentElement = el;
            child.nextSibling = ref;
            if (idx >= 0) {
                if (idx > 0) el.childNodes[idx - 1].nextSibling = child;
                el.childNodes.splice(idx, 0, child);
                if ((child as FakeEl).nodeType === 1) {
                    const cidx = el.children.indexOf(ref as FakeEl);
                    el.children.splice(cidx >= 0 ? cidx : el.children.length, 0, child as FakeEl);
                }
            } else {
                el.appendChild(child);
            }
            return child;
        },
        remove() {
            if (!el.parentNode) return;
            const parent = el.parentNode as FakeEl;
            parent.childNodes = parent.childNodes.filter((n) => n !== el);
            parent.children = parent.children.filter((n) => n !== el);
            el.parentNode = null;
            el.parentElement = null;
        },
        querySelector(sel) {
            if (sel.includes('data-box-select-drag-group')) {
                return (
                    el.children.find((c) => c.hasAttribute('data-box-select-drag-group')) ?? null
                );
            }
            return null;
        },
    };
    return el;
}

function mountWorldWithNodes(ids: string[], nested = false) {
    const world = createEl('div');
    world.className = 'canvas-world';
    const front = nested ? createEl('div') : null;
    const content = nested ? createEl('div') : world;
    if (front) {
        front.setAttribute('data-canvas-world-layer', 'front');
        content.className = 'canvas-content';
        world.appendChild(front);
        front.appendChild(content);
    }

    const elements = new Map<string, HTMLElement>();
    const anchors = new Map<string, { x: number; y: number }>();
    ids.forEach((id, index) => {
        const node = createEl('div');
        node.setAttribute('data-node-id', id);
        node.className = 'node-wrapper';
        node.style.transform = `translate3d(${index * 100}px, ${index * 40}px, 0)`;
        content.appendChild(node);
        elements.set(id, node as unknown as HTMLElement);
        anchors.set(id, { x: index * 100, y: index * 40 });
    });

    const body = createEl('body');
    body.appendChild(world);

    vi.stubGlobal('document', {
        body,
        createElement: () => createEl(),
        querySelector: (sel: string) => {
            if (sel === '.canvas-content') return nested ? content : null;
            if (sel === '[data-canvas-world-layer="front"]') return front;
            if (sel === '.canvas-world') return world;
            const nodeIdMatch = /^\[data-node-id="(.+)"\]$/.exec(sel);
            if (nodeIdMatch) {
                return (elements.get(nodeIdMatch[1]) as unknown as FakeEl) ?? null;
            }
            return null;
        },
    });

    return { world, front, content, elements, anchors };
}

afterEach(() => {
    endBoxSelectDragGroupLayer(null);
    vi.unstubAllGlobals();
});

describe('boxSelectDragGroupLayer', () => {
    it.each([[12, 1], [4, 0.3]])('keeps %i dragged nodes in the toolbar stacking context at zoom %s', (count, zoom) => {
        const { front, content, elements, anchors } = mountWorldWithNodes(
            Array.from({ length: count }, (_, index) => `n${index}`), true,
        );
        front!.style.transform = `scale(${zoom})`;
        const toolbar = createEl();
        toolbar.setAttribute('data-box-select-toolbar', '');
        content.appendChild(toolbar);
        expect(shouldUseBoxSelectDragGroupLayer(count, zoom)).toBe(true);
        expect(beginBoxSelectDragGroupLayer(elements, anchors)).toBe(true);

        const layer = elements.get('n0')!.parentElement!;
        expect(layer.parentElement === toolbar.parentElement).toBe(true);
        setBoxSelectDragGroupLayerDelta(30, -12);
        expect(layer.style.transform).toBe('translate3d(30px, -12px, 0)');
        endBoxSelectDragGroupLayer(anchors);
        expect(elements.get('n0')!.parentElement).toBe(content);
        expect(elements.get('n0')!.style.transform).toBe('translate3d(0px, 0px, 0)');
    });

    it('does not resurrect a React-unmounted shell when release beats the repair frame', () => {
        const { world, elements, anchors } = mountWorldWithNodes(['a', 'b']);
        beginBoxSelectDragGroupLayer(elements, anchors);
        const removed = elements.get('a') as unknown as FakeEl;
        removed.remove(); removed.isConnected = false;
        endBoxSelectDragGroupLayer(anchors);
        expect(removed.parentElement).toBeNull();
        expect(world.children).not.toContain(removed);
    });
    it('keeps small selections on the lightweight per-node path', () => {
        expect(shouldUseBoxSelectDragGroupLayer(2)).toBe(false);
        expect(shouldUseBoxSelectDragGroupLayer(5)).toBe(false);
        expect(shouldUseBoxSelectDragGroupLayer(BOX_SELECT_GROUP_LAYER_MIN_COUNT - 1)).toBe(false);
        expect(shouldUseBoxSelectDragGroupLayer(BOX_SELECT_GROUP_LAYER_MIN_COUNT)).toBe(true);
    });

    it('enables group layer earlier when zoomed far out', () => {
        expect(shouldUseBoxSelectDragGroupLayer(4, 0.3)).toBe(true);
        expect(shouldUseBoxSelectDragGroupLayer(3, 0.3)).toBe(false);
        expect(shouldUseBoxSelectDragGroupLayer(4, 0.8)).toBe(false);
    });

    it('moves all members with a single parent transform', () => {
        const { world, elements, anchors } = mountWorldWithNodes(['a', 'b', 'c']);
        expect(beginBoxSelectDragGroupLayer(elements, anchors)).toBe(true);
        expect(isBoxSelectDragGroupLayerActive()).toBe(true);

        const layer = world.querySelector('[data-box-select-drag-group]') as FakeEl;
        expect(layer).toBeTruthy();
        expect(layer.children.length).toBe(3);
        expect(getBoxSelectDragGroupAnchor('a')).toEqual({ x: 0, y: 0 });
        expect(elements.get('b')!.style.transform).toBe('translate3d(100px, 40px, 0)');

        setBoxSelectDragGroupLayerDelta(30, -12);
        expect(layer.style.transform).toBe('translate3d(30px, -12px, 0)');
        expect(elements.get('a')!.style.transform).toBe('translate3d(0px, 0px, 0)');
        expect(elements.get('c')!.style.transform).toBe('translate3d(200px, 80px, 0)');
    });

    it('re-adopts nodes stolen back to canvas-world', () => {
        const { world, elements, anchors } = mountWorldWithNodes(['a', 'b']);
        beginBoxSelectDragGroupLayer(elements, anchors);

        const stolen = elements.get('a') as unknown as FakeEl;
        world.appendChild(stolen);
        expect(stolen.parentElement).toBe(world);

        ensureBoxSelectDragGroupLayerMembers(elements, anchors);
        const layer = world.querySelector('[data-box-select-drag-group]') as FakeEl;
        expect(stolen.parentElement).toBe(layer);
    });

    it('freezes group-layer anchor only while the live DOM stays under the layer', () => {
        const { world, elements, anchors } = mountWorldWithNodes(['a', 'b']);
        beginBoxSelectDragGroupLayer(elements, anchors);
        expect(shouldFreezeBoxSelectDragGroupAnchor('a')).toBe(true);
        expect(getBoxSelectDragGroupAnchor('a')).toEqual({ x: 0, y: 0 });

        const stolen = elements.get('a') as unknown as FakeEl;
        world.appendChild(stolen);
        // 仍 connected，但不在组层下 → 外壳应改读 live，避免钉在锚点漂移
        expect(shouldFreezeBoxSelectDragGroupAnchor('a')).toBe(false);

        stolen.isConnected = false;
        expect(shouldFreezeBoxSelectDragGroupAnchor('a')).toBe(false);
    });

    it('restores final world positions and homes on end', () => {
        const { world, elements, anchors } = mountWorldWithNodes(['a', 'b']);
        beginBoxSelectDragGroupLayer(elements, anchors);
        setBoxSelectDragGroupLayerDelta(50, 20);

        const finals = new Map([
            ['a', { x: 50, y: 20 }],
            ['b', { x: 150, y: 60 }],
        ]);
        endBoxSelectDragGroupLayer(finals);

        expect(isBoxSelectDragGroupLayerActive()).toBe(false);
        expect(world.querySelector('[data-box-select-drag-group]')).toBeNull();
        expect(elements.get('a')!.parentElement).toBe(world as unknown as HTMLElement);
        expect(elements.get('a')!.style.transform).toBe('translate3d(50px, 20px, 0)');
        expect(elements.get('b')!.style.transform).toBe('translate3d(150px, 60px, 0)');
        expect(getBoxSelectDragGroupAnchor('a')).toBeNull();
    });

    it('clears the parent delta before reparenting so release does not flash world+delta', () => {
        const { world, elements, anchors } = mountWorldWithNodes(['a', 'b']);
        beginBoxSelectDragGroupLayer(elements, anchors);
        setBoxSelectDragGroupLayerDelta(50, 20);
        const layer = world.querySelector('[data-box-select-drag-group]') as FakeEl;
        let transformAtReparent = '';
        const originalAppend = world.appendChild.bind(world);
        world.appendChild = (child: FakeNode) => {
            if (!transformAtReparent) transformAtReparent = layer.style.transform;
            return originalAppend(child);
        };

        endBoxSelectDragGroupLayer(new Map([
            ['a', { x: 50, y: 20 }],
            ['b', { x: 150, y: 60 }],
        ]));

        expect(transformAtReparent).toBe('translate3d(0px, 0px, 0)');
    });
});
