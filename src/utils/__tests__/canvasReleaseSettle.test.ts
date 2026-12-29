import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    beginCanvasReleaseSettle,
    cancelCanvasReleaseSettle,
    isCanvasReleaseSettling,
} from '../canvasReleaseSettle';

const bodyClasses = new Set<string>();
const classList = {
    add: (...names: string[]) => names.forEach((name) => bodyClasses.add(name)),
    remove: (...names: string[]) => names.forEach((name) => bodyClasses.delete(name)),
    contains: (name: string) => bodyClasses.has(name),
};

describe('canvasReleaseSettle', () => {
    beforeEach(() => {
        bodyClasses.clear();
        Object.defineProperty(globalThis, 'document', {
            configurable: true,
            value: { body: { classList } },
        });
    });

    afterEach(() => {
        cancelCanvasReleaseSettle();
        bodyClasses.clear();
    });

    it('reports settling only while the body class is on', () => {
        expect(isCanvasReleaseSettling()).toBe(false);
        beginCanvasReleaseSettle();
        expect(isCanvasReleaseSettling()).toBe(true);
        cancelCanvasReleaseSettle();
        expect(isCanvasReleaseSettling()).toBe(false);
    });
});
