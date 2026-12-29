import { describe, expect, it } from 'vitest';
import { CANVAS_NODE_CONTENT_KEYS, flattenCanvasNodeContentServices, patchCanvasNodeContentServices, type CanvasNodeContentServices } from '../CanvasNodeContentServices';

describe('node content service boundary', () => {
    it('assigns each public field exactly once', () => {
        const keys = Object.values(CANVAS_NODE_CONTENT_KEYS).flat();
        expect(new Set(keys).size).toBe(keys.length);
    });
    it('forwards every domain field without cloning, wrapping, or mutation', () => {
        const expected: Record<string, unknown> = {};
        const services = Object.fromEntries(Object.entries(CANVAS_NODE_CONTENT_KEYS).map(([domain, keys]) => [
            domain, Object.freeze(Object.fromEntries(keys.map(key => {
                const value = Object.freeze({ key }); expected[key] = value; return [key, value];
            }))),
        ])) as unknown as CanvasNodeContentServices;
        Object.freeze(services);
        const flat = flattenCanvasNodeContentServices(services);
        expect(Object.keys(flat).sort()).toEqual(Object.keys(expected).sort());
        for (const key of Object.keys(expected)) expect(flat[key as keyof typeof flat]).toBe(expected[key]);
    });
    it('does not cache old commands or manufacture omitted optional values', () => {
        const empty = Object.fromEntries(Object.keys(CANVAS_NODE_CONTENT_KEYS).map(key => [key, {}]));
        const command = () => 'new';
        const old = flattenCanvasNodeContentServices(empty as CanvasNodeContentServices);
        const next = flattenCanvasNodeContentServices({ ...empty, generation: { generate: command } } as unknown as CanvasNodeContentServices);
        expect(old).toEqual({});
        expect(next).toEqual({ generate: command });
        expect(next.generate).toBe(command);
    });
    it('patches only touched domains and keeps other domain identity', () => {
        const services = Object.fromEntries(Object.entries(CANVAS_NODE_CONTENT_KEYS).map(([domain, keys]) => [
            domain, Object.fromEntries(keys.map(key => [key, key])),
        ])) as unknown as CanvasNodeContentServices;
        const next = patchCanvasNodeContentServices(services, { isDark: false, isDownloading: true });
        expect(next).not.toBe(services);
        expect(next.presentation).not.toBe(services.presentation);
        expect(next.media).not.toBe(services.media);
        expect(next.generation).toBe(services.generation);
        expect(next.document).toBe(services.document);
        expect(next.presentation.isDark).toBe(false);
        expect(next.media.isDownloading).toBe(true);
        expect(patchCanvasNodeContentServices(services, {})).toBe(services);
    });
});
