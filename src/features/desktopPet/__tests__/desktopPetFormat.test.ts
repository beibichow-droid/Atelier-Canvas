import { describe, expect, it } from 'vitest';
import {
    inferSpriteVersion,
    lookCell,
    lookIndexFromDegrees,
    lookIndexFromVector,
    parsePetManifest,
    resolveAtlas,
} from '../desktopPetFormat';

describe('desktopPetFormat', () => {
    it('parses Codex v2 pet.json and slugs the id', () => {
        expect(
            parsePetManifest({
                displayName: '喵喵 · 洛克伙伴',
                description: 'v2',
                spriteVersionNumber: 2,
                spritesheetPath: 'spritesheet.png',
            }),
        ).toMatchObject({
            id: '喵喵-洛克伙伴',
            spriteVersionNumber: 2,
            spritesheetPath: 'spritesheet.png',
        });
    });

    it('infers v1/v2 from atlas ratio and resolves cell size for 4x sheets', () => {
        expect(inferSpriteVersion(1536, 1872)).toBe(1);
        expect(inferSpriteVersion(1536, 2288)).toBe(2);
        expect(resolveAtlas(3072, 4576, 2)).toMatchObject({
            version: 2,
            cols: 8,
            rows: 11,
            cellW: 384,
            cellH: 416,
            hasLookRows: true,
        });
    });

    it('maps look vectors in screen coordinates', () => {
        expect(lookIndexFromVector(0, -80)).toBe(lookIndexFromDegrees(0));
        expect(lookIndexFromVector(80, 0)).toBe(lookIndexFromDegrees(90));
        expect(lookIndexFromVector(0, 80)).toBe(lookIndexFromDegrees(180));
        expect(lookIndexFromVector(-80, 0)).toBe(lookIndexFromDegrees(270));
        expect(lookIndexFromVector(1, 1)).toBeNull();
        expect(lookCell(4)).toEqual({ row: 9, col: 4 });
        expect(lookCell(12)).toEqual({ row: 10, col: 4 });
    });
});
