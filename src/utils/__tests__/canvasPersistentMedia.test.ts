import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    acquireCanvasPersistentImage,
    getCanvasPersistentMediaHolders,
    releaseCanvasPersistentImage,
    resetCanvasPersistentMediaForTests,
    syncCanvasPersistentImageSrc,
} from '../canvasPersistentMedia';

class FakeEl {
    tagName: string;
    children: FakeEl[] = [];
    parentNode: FakeEl | null = null;
    isConnected = false;
    dataset: Record<string, string> = {};
    style: { cssText: string } = { cssText: '' };
    alt = '';
    draggable = false;
    decoding = '';
    attributes: Record<string, string> = {};
    _id = '';
    _src = '';
    srcWrites = 0;

    constructor(tagName: string) {
        this.tagName = tagName;
    }

    get id() {
        return this._id;
    }

    set id(value: string) {
        this._id = value;
        if (value) byId.set(value, this);
    }

    get src() {
        return this._src;
    }

    set src(value: string) {
        this._src = String(value);
        this.attributes.src = this._src;
        this.srcWrites += 1;
    }

    getAttribute(name: string) {
        if (name === 'src') return this._src || null;
        if (name === 'id') return this._id || null;
        return this.attributes[name] ?? null;
    }

    setAttribute(name: string, value: string) {
        this.attributes[name] = value;
        if (name === 'id') this.id = value;
        if (name === 'src') this.src = value;
    }

    appendChild(child: FakeEl) {
        if (child.parentNode) {
            child.parentNode.children = child.parentNode.children.filter((item) => item !== child);
        }
        child.parentNode = this;
        child.isConnected = true;
        this.children.push(child);
        return child;
    }

    remove() {
        if (this.parentNode) {
            this.parentNode.children = this.parentNode.children.filter((item) => item !== this);
        }
        this.parentNode = null;
        this.isConnected = false;
    }
}

const byId = new Map<string, FakeEl>();
const body = new FakeEl('body');
body.isConnected = true;

function installMinimalDocument() {
    byId.clear();
    body.children = [];
    (globalThis as unknown as { document: unknown }).document = {
        body,
        getElementById(id: string) {
            return byId.get(id) || null;
        },
        createElement(tag: string) {
            return new FakeEl(tag);
        },
    };
}

describe('canvasPersistentMedia', () => {
    beforeEach(() => {
        installMinimalDocument();
        resetCanvasPersistentMediaForTests();
        installMinimalDocument();
    });

    afterEach(() => {
        resetCanvasPersistentMediaForTests();
    });

    it('reuses the same img and counts overlapping holders', () => {
        const first = acquireCanvasPersistentImage('node-a');
        const second = acquireCanvasPersistentImage('node-a');
        expect(first).toBe(second);
        expect(first).toBeTruthy();
        expect(getCanvasPersistentMediaHolders('node-a')).toBe(2);
        releaseCanvasPersistentImage('node-a', first as HTMLImageElement);
        expect(getCanvasPersistentMediaHolders('node-a')).toBe(1);
        releaseCanvasPersistentImage('node-a', first as HTMLImageElement);
        expect(getCanvasPersistentMediaHolders('node-a')).toBe(0);
    });

    it('parks the img after the last holder releases', () => {
        const host = document.createElement('div') as unknown as FakeEl;
        body.appendChild(host);
        const img = acquireCanvasPersistentImage('node-b') as unknown as FakeEl;
        host.appendChild(img);
        releaseCanvasPersistentImage('node-b', img as unknown as HTMLImageElement);
        expect(getCanvasPersistentMediaHolders('node-b')).toBe(0);
        expect((img.parentNode as FakeEl | null)?.id).toBe('canvas-persistent-media-pool');
    });

    it('does not reset src when it is already the same', () => {
        const img = acquireCanvasPersistentImage('node-c') as unknown as FakeEl;
        const changed = syncCanvasPersistentImageSrc(img as unknown as HTMLImageElement, 'asset://preview.webp');
        const again = syncCanvasPersistentImageSrc(img as unknown as HTMLImageElement, 'asset://preview.webp');
        expect(changed).toBe(true);
        expect(again).toBe(false);
        expect(img.srcWrites).toBe(1);
        releaseCanvasPersistentImage('node-c', img as unknown as HTMLImageElement);
    });
});
