import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { ACTION_CATEGORIES, CHARACTER_ACTIONS, actionFrameLayout, actionInputProblem, actionPages, actionPrompt, actionSelectionJson, defaultActionDraft, parseActionDraft, readActionSelection } from './characterActions';

describe('character actions through canvas generation contracts', () => {
    it('plans every frame exactly once and bounds every model request to a 6 by 6 square', () => {
        expect(CHARACTER_ACTIONS).toHaveLength(289); expect(new Set(CHARACTER_ACTIONS.map(action => action.id)).size).toBe(289);
        expect(new Set(CHARACTER_ACTIONS.map(action => action.category))).toEqual(new Set(ACTION_CATEGORIES));
        expect(CHARACTER_ACTIONS.reduce((sum, action) => sum + action.frames.reduce((total, frames) => total + frames, 0), 0)).toBe(2857);
        for (const action of CHARACTER_ACTIONS) {
            const pages = actionPages(action), layout = actionFrameLayout(action, 256), seen = new Set<string>();
            for (const page of pages) {
                expect(page.grid).toBeLessThanOrEqual(6);
                page.counts.forEach((count, direction) => {
                    for (let frame = 0; frame < count; frame++) {
                        const key = `${direction}-${page.start + frame}`;
                        expect(seen.has(key)).toBe(false); seen.add(key);
                        const x = frame % page.columns, y = direction * page.blockRows + Math.floor(frame / page.columns);
                        expect(x).toBeLessThan(page.grid); expect(y).toBeLessThan(page.grid);
                    }
                });
            }
            expect(seen.size).toBe(action.frames.reduce((sum, frames) => sum + frames, 0));
            layout.frames.flat().forEach(frame => { expect(frame.x + frame.width).toBeLessThanOrEqual(layout.columns * 256); expect(frame.y + frame.height).toBeLessThanOrEqual(layout.rows * 256); });
        }
    });
    it('binds identity, physical frame coordinates, motion notes and loop semantics to each actual request', () => {
        const draft = { ...defaultActionDraft(), description: '银发旅行者', unarmed: true, notes: { 'motion-005': '保持左侧披风，脚步轻快' } };
        const walk = CHARACTER_ACTIONS.find(action => action.id === 'motion-005')!;
        const prompt = actionPrompt(walk, draft, actionPages(walk)[0]);
        expect(prompt).toContain('银发旅行者'); expect(prompt).toContain(draft.notes['motion-005']); expect(prompt).toContain('6 × 6');
        expect(actionPages(walk)[0]).toMatchObject({ columns: 6, blockRows: 1 });
        expect(actionFrameLayout(walk, 128)).toMatchObject({ columns: 6, rows: 3 });
        expect(prompt).toContain('双腿交替迈步'); expect(prompt).toContain('不得把同一姿势原样复制到所有帧');
        expect(prompt).toContain('严格右侧面'); expect(prompt).toContain('第 3 行'); expect(prompt).toContain('首尾相接'); expect(prompt).toContain('空手');
        expect(prompt).toContain('纯色图只是空白'); expect(actionPrompt(walk, draft, actionPages(walk)[0], true)).toContain('第一张输入图只负责角色身份');
        const fallen = CHARACTER_ACTIONS.find(action => action.id === 'motion-283')!;
        expect(actionPrompt(fallen, draft, actionPages(fallen)[0])).toContain('不要强行把最后一帧变回待机');
    });
    it('validates descriptions, restores only stable references, and round-trips selections without credentials', () => {
        const draft = defaultActionDraft(); expect(actionInputProblem(draft)).toContain('角色');
        draft.description = '旅行者'; expect(actionInputProblem(draft)).toBe('');
        draft.selected = []; expect(actionInputProblem(draft)).toContain('至少');
        const restored = parseActionDraft(JSON.stringify({ ...defaultActionDraft(), selected: ['motion-001', 'unknown', 'motion-001'], reference: { url: 'blob:expired' }, fps: 100, key: 'private-secret' }));
        expect(restored.selected).toEqual(['motion-001']); expect(restored.reference).toBeUndefined(); expect(restored.fps).toBe(8);
        expect(JSON.stringify(restored)).not.toContain('private-secret');
        expect(readActionSelection(actionSelectionJson(restored))).toEqual({ selected: restored.selected, notes: {} });
        expect(() => readActionSelection('{broken')).toThrow(); expect(() => readActionSelection('{}')).toThrow();
        expect(() => readActionSelection('x'.repeat(256 * 1024 + 1))).toThrow('256 KB');
    });
    it('retains full animation metadata and original asset references through closed memory and SQL', () => {
        const draft = { ...defaultActionDraft(), reference: { url: '', assetId: 'identity-original', thumbnailUrl: 'asset://localhost/thumbnails/identity.webp' } };
        const action = CHARACTER_ACTIONS[0];
        const item: HistoryItem = { id: 'action-sql', type: 'image', url: '', status: 'completed', modelName: 'model', time: '', studioTool: 'character-actions', _assetId: 'atlas-original', thumbnailUrl: 'asset://localhost/thumbnails/atlas.webp',
            characterActions: { batchId: 'batch', actionId: action.id, draft, ...actionFrameLayout(action, draft.cellSize) } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'atlas-original', payload: { studioTool: 'character-actions', characterActions: item.characterActions, thumbnailUrl: item.thumbnailUrl } });
        expect(isCacheDirectoryContentKey('qiaodoumayi_character_actions_v1')).toBe(true);
    });
});
