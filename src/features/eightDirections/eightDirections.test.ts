import { describe, expect, it } from 'vitest';
import { clearDirectionBackground, defaultDirectionDraft, DIAGONALS, directionCellRect, directionInputProblem, directionPixelBounds, directionPrompt, DIRECTION_CELLS, parseDirectionDraft } from './eightDirections';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import type { HistoryItem } from '../../types';

describe('game character direction sheets', () => {
    it('keeps originals, thumbnails, parameters and all nine cells through closed history and SQL serialization', () => {
        const draft = { ...defaultDirectionDraft(), description: '八方向骑士', cellSize: 512 as const };
        const cells = Object.fromEntries(DIRECTION_CELLS.map(cell => [cell.id, { url: '', assetId: `original-${cell.id}`, thumbnailUrl: `https://cdn.test/thumbnails/${cell.id}.webp`, name: cell.label }]));
        const item: HistoryItem = { id: 'direction-sql', type: 'image', url: '', _assetId: 'sheet-original', thumbnailUrl: 'https://cdn.test/thumbnails/sheet.webp',
            status: 'completed', modelName: 'model', time: '', studioTool: 'eight-directions', eightDirections: { draft, cells, warnings: [] } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        const row = JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)));
        expect(row.assetId).toBe('sheet-original');
        expect(row.payload).toMatchObject({ studioTool: 'eight-directions', thumbnailUrl: item.thumbnailUrl, eightDirections: item.eightDirections });
        expect(Object.keys(row.payload.eightDirections.cells)).toHaveLength(9);
        expect(row.payload.eightDirections.cells.front.url).toBe('');
    });
    it('covers every pixel exactly once even when model dimensions are not divisible by three', () => {
        const width = 1024, height = 1025, seen = new Uint8Array(width * height);
        for (let i = 0; i < 9; i++) {
            const rect = directionCellRect(width, height, i, 3);
            for (let y = rect.y; y < rect.y + rect.height; y++) for (let x = rect.x; x < rect.x + rect.width; x++) seen[y * width + x]++;
        }
        expect(seen.every(n => n === 1)).toBe(true);
        expect(DIRECTION_CELLS.map(c => c.id)).toEqual(['backLeft', 'back', 'backRight', 'left', 'center', 'right', 'frontLeft', 'front', 'frontRight']);
    });
    it('removes connected outer background while preserving an enclosed costume area of the same colour', () => {
        const data = new Uint8ClampedArray(7 * 7 * 4).fill(255);
        for (let y = 1; y < 6; y++) for (let x = 1; x < 6; x++) {
            if (x !== 1 && x !== 5 && y !== 1 && y !== 5) continue;
            const p = (y * 7 + x) * 4; data[p] = 30; data[p + 1] = 60; data[p + 2] = 90;
        }
        clearDirectionBackground(data, 7, 7, [255, 255, 255]);
        expect(data[3]).toBe(0); expect(data[(3 * 7 + 3) * 4 + 3]).toBe(255);
        expect(directionPixelBounds(data, 7, 7)).toEqual({ x: 1, y: 1, width: 5, height: 5, count: 25 });
        clearDirectionBackground(new Uint8ClampedArray(4 * 4 * 4).fill(255), 4, 4, [255, 255, 255]);
        expect(directionPixelBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull();
    });
    it('requires meaningful inputs and explicit symmetry before supplying a missing side', () => {
        const draft = defaultDirectionDraft(); expect(directionInputProblem(draft)).toContain('角色图');
        draft.description = '佩剑骑士'; expect(directionInputProblem(draft)).toBe('');
        draft.mode = 'complete'; expect(directionInputProblem(draft)).toContain('正面和背面');
        draft.views = { front: { assetId: 'front', url: '' }, back: { assetId: 'back', url: '' }, right: { assetId: 'right', url: '' } };
        expect(directionInputProblem(draft)).toContain('对称'); draft.symmetry = true;
        expect(directionInputProblem(draft)).toBe(''); draft.targets = []; expect(directionInputProblem(draft)).toContain('至少');
    });
    it('binds actual reference order and only fills selected diagonals, with style-specific constraints', () => {
        const draft = defaultDirectionDraft(); draft.mode = 'complete'; draft.targets = ['frontLeft'];
        draft.views = { front: { assetId: 'front', url: '' }, back: { assetId: 'back', url: '' }, right: { assetId: 'right', url: '' } };
        const prompt = directionPrompt(draft);
        expect(prompt).toContain('image 3 = 右侧 / right'); expect(prompt).not.toContain('image 4');
        expect(prompt.match(/EMPTY, background only/g)).toHaveLength(3); expect(prompt).toContain('Row 2, column 1: front three-quarter');
        expect(prompt).toContain('Do not redraw'); expect(prompt).not.toContain('no smoothing');
        draft.style = 'pixel'; expect(directionPrompt(draft)).toContain('no smoothing');
        expect(DIAGONALS).toHaveLength(4);
    });
    it('restores stable media, filters invalid options and keeps all per-direction assets in cold history', () => {
        const draft = parseDirectionDraft(JSON.stringify({ version: 1, cellSize: 9999, color: 'bad', targets: ['backLeft', 'unknown'],
            views: { front: { url: 'blob:expired' }, back: { assetId: 'cached', url: '' } } }));
        expect(draft.views.front).toBeUndefined(); expect(draft.views.back?.assetId).toBe('cached');
        expect(draft.cellSize).toBe(256); expect(draft.color).toBe('#ffffff'); expect(draft.targets).toEqual(['backLeft']);
        const eightDirections = { draft, cells: { backLeft: { assetId: 'diagonal', url: '' } }, warnings: [] };
        const [cold] = packHistoryForClosedPanelMemory([{ id: 'test', type: 'image', url: '', status: 'completed', progress: 100,
            modelName: 'model', time: '', studioTool: 'eight-directions', eightDirections }]);
        expect(cold.eightDirections).toEqual(eightDirections); expect(isCacheDirectoryContentKey('qiaodoumayi_eight_directions_v1')).toBe(true);
    });
    it('restores a tool-specific Key id without persisting credential contents', () => {
        const draft = parseDirectionDraft(JSON.stringify({ ...defaultDirectionDraft(), savedApiKeyId: 'game-key', key: 'private-value' }));
        expect(draft.savedApiKeyId).toBe('game-key'); expect(JSON.stringify(draft)).not.toContain('private-value');
        expect(parseDirectionDraft(JSON.stringify({ version: 1 })).savedApiKeyId).toBe('');
    });
});
