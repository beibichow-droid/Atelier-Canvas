import { afterEach, describe, expect, it } from 'vitest';
import {
    getDesktopPetCatalog,
    getDesktopPetSettings,
    setDesktopPetSettings,
    upsertImportedPet,
    removeImportedPet,
    getActiveDesktopPet,
} from '../desktopPetStore';

describe('desktopPetStore', () => {
    afterEach(() => {
        setDesktopPetSettings({ enabled: true, size: 'medium', activePetId: 'codex', pos: null, linkMode: 'all', hoverAnimate: false });
    });

    it('returns a stable settings snapshot until a write happens', () => {
        const first = getDesktopPetSettings();
        const second = getDesktopPetSettings();
        expect(first).toBe(second);
        const next = setDesktopPetSettings({ enabled: true, size: 'large' });
        expect(next.enabled).toBe(true);
        expect(next.size).toBe('large');
        expect(getDesktopPetSettings()).toBe(next);
        expect(getDesktopPetCatalog()[0]?.id).toBe('codex');
        expect(first.hoverAnimate).toBe(false);
        expect(setDesktopPetSettings({ hoverAnimate: true }).hoverAnimate).toBe(true);
    });

    it('keeps every bundled pet selectable after importing and removing a custom pet', () => {
        const ids = ['codex', 'dewey', 'fireball', 'hoots', 'rocky', 'seedy', 'stacky', 'bsod', 'null-signal'];
        expect(getDesktopPetCatalog().filter((pet) => pet.source === 'bundled').map((pet) => pet.id)).toEqual(ids);
        upsertImportedPet({ id: 'test-custom', displayName: '测试', description: '', source: 'imported', spriteVersionNumber: 2, spritesheetPath: 'spritesheet.webp' });
        removeImportedPet('test-custom');
        for (const id of ids) {
            setDesktopPetSettings({ activePetId: id });
            expect(getActiveDesktopPet()).toMatchObject({ id, source: 'bundled', spriteVersionNumber: 2 });
            expect(getActiveDesktopPet().spritesheetUrl).toContain(`/desktop-pets/${id}/`);
        }
    });

    it('drops the old miaomiao default and falls back to Codex', () => {
        expect(getDesktopPetCatalog().some((pet) => pet.id === 'miaomiao')).toBe(false);
        expect(setDesktopPetSettings({ activePetId: 'miaomiao' }).activePetId).toBe('codex');
        expect(getActiveDesktopPet().id).toBe('codex');
    });
});
