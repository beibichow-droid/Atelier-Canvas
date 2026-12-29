import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { parsePixelCharacterDraft, pixelCharacterPrompt, pixelCharacterVariant, processPixelCharacter } from './pixelCharacter';

const rgba = (size: number, color: number[]) => new Uint8ClampedArray(Array.from({ length: size }, () => color).flat());
describe('preset pixel character', () => {
    it('binds template first, optional identity second, grid, background and empty hands independently', () => {
        const draft = parsePixelCharacterDraft(null); draft.description = '银发蓝衣旅行者'; draft.color = '#800080';
        const prompt = pixelCharacterPrompt(draft);
        for (const value of ['第 1 张', '8 列 × 4 行', '32 × 64', '#800080', '银发蓝衣旅行者', '双手空着']) expect(prompt).toContain(value);
        expect(prompt).not.toContain('第 2 张是角色身份图');
        draft.reference = { url: '', assetId: 'identity-original' }; draft.unarmed = false;
        expect(pixelCharacterPrompt(draft)).toContain('第 2 张是角色身份图'); expect(pixelCharacterPrompt(draft)).not.toContain('双手空着');
    });
    it('restores stable references and settings without credentials or expired blob URLs', () => {
        const draft = parsePixelCharacterDraft(JSON.stringify({ reference: { url: 'blob:expired' }, description: 'x'.repeat(2500), color: 'bad', key: 'private-secret' }));
        expect(draft.reference).toBeUndefined(); expect(draft.description).toHaveLength(2000); expect(draft.color).toBe('#ffffff');
        expect(JSON.stringify(draft)).not.toContain('private-secret');
        expect(parsePixelCharacterDraft('{broken').unarmed).toBe(true);
    });
    it('uses pixel centre nearest-neighbour sampling without smoothing or modifying source', () => {
        const source = new Uint8ClampedArray(512 * 256 * 4);
        for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) source.set([x % 256, y, 200, 255], (y * 512 + x) * 4);
        const result = processPixelCharacter(source, 512, 256), offset = (200 * 256 + 100) * 4;
        expect([...result.slice(offset, offset + 4)]).toEqual([201, 200, 200, 255]); expect(source[3]).toBe(255);
        expect(result).toHaveLength(256 * 256 * 4);
    });
    it('removes only corner-connected colour and keeps enclosed matching colours and nonbackground RGBA', () => {
        const source = rgba(256 * 256, [0, 255, 0, 255]);
        const set = (x: number, y: number, color: number[]) => source.set(color, (y * 256 + x) * 4);
        for (let i = 100; i <= 110; i++) { set(i, 100, [30, 40, 90, 255]); set(i, 110, [30, 40, 90, 255]); set(100, i, [30, 40, 90, 255]); set(110, i, [30, 40, 90, 255]); }
        set(20, 20, [80, 255, 0, 255]); set(21, 20, [81, 255, 0, 173]);
        const result = processPixelCharacter(source, 256, 256);
        expect(result[3]).toBe(0); expect(result[(105 * 256 + 105) * 4 + 3]).toBe(255);
        expect(result[(20 * 256 + 20) * 4 + 3]).toBe(0);
        expect([...result.slice((20 * 256 + 21) * 4, (20 * 256 + 21) * 4 + 4)]).toEqual([81, 255, 0, 173]);
        expect(result[(100 * 256 + 105) * 4 + 3]).toBe(255);
    });
    it('keeps all transparent pixels transparent', () => { const result = processPixelCharacter(rgba(256 * 256, [0, 0, 0, 0]), 256, 256); expect(result.every(value => value === 0)).toBe(true); });
    it('retains both variants and references through cold history packing and SQL payload', () => {
        const original = { url: '', assetId: 'raw-original', thumbnailUrl: 'asset://thumb/raw.webp' };
        const processed = { url: '', assetId: 'transparent-original', thumbnailUrl: 'asset://thumb/transparent.webp' };
        const item: HistoryItem = { id: 'pixel-sql', type: 'image', url: '', status: 'completed', modelName: 'model', time: '', studioTool: 'pixel-character',
            pixelCharacter: { draft: parsePixelCharacterDraft(null), original, processed, originalWidth: 1024, originalHeight: 1024 } };
        const transparent = pixelCharacterVariant(item, true), raw = pixelCharacterVariant(transparent, false);
        expect(transparent._assetId).toBe(processed.assetId); expect(transparent.width).toBe(256);
        expect(raw._assetId).toBe(original.assetId); expect(raw.width).toBe(1024); expect(raw.pixelCharacter?.processed).toBe(processed);
        const [cold] = planHistoryWrite([], [transparent], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: processed.assetId, payload: { studioTool: 'pixel-character', pixelCharacter: JSON.parse(JSON.stringify(item.pixelCharacter)) } });
        expect(isCacheDirectoryContentKey('qiaodoumayi_pixel_character_v1')).toBe(true);
    });
});
