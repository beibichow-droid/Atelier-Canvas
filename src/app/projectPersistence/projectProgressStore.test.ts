import { describe, expect, it, vi } from 'vitest';
import { createProjectProgressStore } from './projectProgressStore';

describe('workspace-local project progress', () => {
    it('publishes before notification and preserves snapshot identity on duplicate reports', () => {
        const store = createProjectProgressStore(), initial = store.getSnapshot();
        const listener = vi.fn(() => expect(store.getSnapshot()).toEqual({ percent: 25, message: 'resources' }));
        store.subscribe(listener);
        store.report(0); expect(store.getSnapshot()).toBe(initial);
        store.report(25, 'resources'); const current = store.getSnapshot();
        store.report(25, 'resources'); expect(store.getSnapshot()).toBe(current);
        expect(listener).toHaveBeenCalledTimes(1);
    });
    it('unsubscribes, retains latest progress while closed, and supports reset', () => {
        const store = createProjectProgressStore(), listener = vi.fn();
        const unsubscribe = store.subscribe(listener); unsubscribe(); unsubscribe();
        store.report(70, 'closed'); expect(listener).not.toHaveBeenCalled();
        expect(store.getSnapshot()).toEqual({ percent: 70, message: 'closed' });
        store.subscribe(listener); store.report(0);
        expect(store.getSnapshot()).toEqual({ percent: 0, message: '' });
        expect(listener).toHaveBeenCalledTimes(1);
    });
    it('never shares snapshots or listeners between workspaces', () => {
        const first = createProjectProgressStore(), second = createProjectProgressStore(), listener = vi.fn();
        second.subscribe(listener); const initial = second.getSnapshot(); first.report(100, 'done');
        expect(second.getSnapshot()).toBe(initial); expect(listener).not.toHaveBeenCalled();
    });
});
