import { beforeEach, describe, expect, it } from 'vitest';
import { getStudioView, goStudioCanvas, goStudioHome, goStudioInspiration } from '../../app/studioShell/studioShellStore';
import { closeInspirationBrowse, flushInspirationPlace, getInspirationSeen, inspirationPageForAnchor, readInspirationPlace, reloadInspirationBrowseForTests, rememberInspirationPlace, resetInspirationBrowseForTests, studioSwitchSlots } from './inspirationBrowseSession';

describe('inspiration browse switch', () => {
    beforeEach(() => {
        goStudioHome();
        resetInspirationBrowseForTests();
    });

    it('keeps the switch to one row of canvas, tool, and inspiration', () => {
        expect(studioSwitchSlots(false, false)).toEqual(['canvas']);
        expect(studioSwitchSlots(true, false)).toEqual(['canvas', 'tool']);
        expect(studioSwitchSlots(false, true)).toEqual(['canvas', 'inspiration']);
        expect(studioSwitchSlots(true, true)).toEqual(['canvas', 'tool', 'inspiration']);
    });

    it('turns the saved item index into a page without leaving the list', () => {
        expect(inspirationPageForAnchor(0, 12, 40)).toBe(0);
        expect(inspirationPageForAnchor(24, 12, 40)).toBe(2);
        expect(inspirationPageForAnchor(99, 12, 40)).toBe(3);
        expect(inspirationPageForAnchor(24, 12, 0)).toBe(0);
    });

    it('shows the inspiration switch only after it is opened', () => {
        const memory = new Map<string, string>();
        const storage = {
            getItem: (key: string) => memory.get(key) ?? null,
            setItem: (key: string, value: string) => { memory.set(key, value); },
            removeItem: (key: string) => { memory.delete(key); },
            clear: () => memory.clear(),
            key: () => null,
            length: 0,
        } as Storage;
        const previous = globalThis.sessionStorage;
        globalThis.sessionStorage = storage;
        try {
            memory.set('qiaodoumayi_inspiration_browse', JSON.stringify({ seen: true, place: { anchor: 24, scrollTop: 180, model: '', source: '', tag: '', query: '', favorites: false } }));
            reloadInspirationBrowseForTests();
            expect(getInspirationSeen()).toBe(false);
            expect(readInspirationPlace().anchor).toBe(24);
            goStudioInspiration();
            expect(getInspirationSeen()).toBe(true);
        } finally {
            globalThis.sessionStorage = previous;
        }
    });

    it('remembers that inspiration was opened and where the list was', () => {
        expect(getInspirationSeen()).toBe(false);
        goStudioInspiration();
        expect(getStudioView()).toBe('inspiration');
        expect(getInspirationSeen()).toBe(true);
        rememberInspirationPlace({ anchor: 24, scrollTop: 180, model: 'Seedance', source: 'youmind-seedance', tag: '', query: '镜头', favorites: false });
        flushInspirationPlace();
        expect(readInspirationPlace()).toMatchObject({ anchor: 24, scrollTop: 180, model: 'Seedance', query: '镜头' });
        goStudioHome();
        expect(getInspirationSeen()).toBe(true);
        expect(readInspirationPlace().anchor).toBe(24);
    });

    it('closes the inspiration switch and returns to canvas when it is open', () => {
        goStudioInspiration();
        expect(getInspirationSeen()).toBe(true);
        closeInspirationBrowse();
        expect(getInspirationSeen()).toBe(false);
        expect(getStudioView()).toBe('canvas');
        goStudioInspiration();
        goStudioHome();
        closeInspirationBrowse();
        expect(getInspirationSeen()).toBe(false);
        expect(getStudioView()).toBe('home');
    });
});
