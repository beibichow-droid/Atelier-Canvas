import { describe, expect, it, vi } from 'vitest';
import { createLibraryPanelStore, type LibraryPanelKey } from '../libraryPanelStore';
const keys: LibraryPanelKey[] = ['characters', 'kling', 'rh'];
describe('library visibility projection and transactions', () => {
    for (const from of keys) for (const to of keys) it(`${from} -> ${to} publishes no empty-layout intermediate snapshot`, () => {
        const store = createLibraryPanelStore(); store.set(from, true);
        const occupied: boolean[] = [];
        store.subscribe(() => occupied.push(store.occupied()));
        store.batch(() => { store.set(from, false); store.set(to, true); });
        expect(occupied).toEqual([true]);
        expect(keys.filter(key => store.get(key))).toEqual([to]);
    });
    it('nested batches flush once and setters read immediate current state', () => {
        const store = createLibraryPanelStore(), listener = vi.fn(); store.subscribe(listener);
        store.batch(() => { store.set('rh', true); store.batch(() => store.set('rh', previous => !previous)); expect(store.get('rh')).toBe(false); expect(listener).not.toHaveBeenCalled(); });
        expect(listener).toHaveBeenCalledTimes(1);
    });
    it('a throwing transaction still releases batching and publishes completed writes', () => {
        const store = createLibraryPanelStore(), listener = vi.fn(); store.subscribe(listener);
        expect(() => store.batch(() => { store.set('kling', true); throw new Error('action'); })).toThrow('action');
        expect(listener).toHaveBeenCalledTimes(1); store.set('kling', false); expect(listener).toHaveBeenCalledTimes(2);
    });
    it('unchanged setters and empty batches do not notify', () => {
        const store = createLibraryPanelStore(), listener = vi.fn(); store.subscribe(listener);
        store.batch(() => store.set('rh', false)); store.batch(() => {}); expect(listener).not.toHaveBeenCalled();
    });
});
