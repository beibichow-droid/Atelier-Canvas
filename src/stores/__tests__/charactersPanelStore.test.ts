import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeCharactersPanel, getIsCharactersOpen, setCharactersOpen, subscribeCharactersPanel } from '../charactersPanelStore';

afterEach(closeCharactersPanel);
describe('characters panel visibility', () => {
    it('starts closed and supports direct node-action opens and closes', () => {
        expect(getIsCharactersOpen()).toBe(false);
        setCharactersOpen(true); expect(getIsCharactersOpen()).toBe(true);
        closeCharactersPanel(); expect(getIsCharactersOpen()).toBe(false);
    });
    it('functional setters read current state for repeated batched calls', () => {
        setCharactersOpen(previous => !previous);
        setCharactersOpen(previous => !previous);
        expect(getIsCharactersOpen()).toBe(false);
    });
    it('notifies only after changed state is observable', () => {
        const snapshots: boolean[] = [];
        const unsubscribe = subscribeCharactersPanel(() => snapshots.push(getIsCharactersOpen()));
        try {
            setCharactersOpen(false); setCharactersOpen(true); setCharactersOpen(true);
            setCharactersOpen(previous => previous); closeCharactersPanel(); closeCharactersPanel();
            expect(snapshots).toEqual([true, false]);
        } finally { unsubscribe(); }
    });
    it('unsubscribe is idempotent and does not disturb other consumers', () => {
        const a = vi.fn(), b = vi.fn();
        const offA = subscribeCharactersPanel(a), offB = subscribeCharactersPanel(b);
        try {
            offA(); offA(); setCharactersOpen(true);
            expect(a).not.toHaveBeenCalled(); expect(b).toHaveBeenCalledTimes(1);
        } finally { offA(); offB(); }
    });
    it('throwing updater cannot publish partial state', () => {
        expect(() => setCharactersOpen(() => { throw new Error('updater'); })).toThrow('updater');
        expect(getIsCharactersOpen()).toBe(false);
    });
});
