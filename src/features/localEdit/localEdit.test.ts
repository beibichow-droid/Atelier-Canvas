import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { buildLocalEditPlan, chooseLocalCandidate, localEditProblem, newLocalMark, normalizeLocalBox, normalizeMaterial, parseLocalDraft, parseLocalRecognition, type LocalEditProject, type LocalMark } from './localEdit';

function fixture(): LocalEditProject {
    const marks: LocalMark[] = [];
    for (const mode of ['textEdit', 'material', '', 'replaceImage', 'remove'] as const) {
        marks.push({ ...newLocalMark({ x: .2, y: .5 }, marks), name: `物体${marks.length + 1}`, mode, text: '换成蓝色', replacement: { url: 'replacement.png' } });
    }
    return { version: 1, id: 'p', name: '原图', source: { url: '', assetId: 'original' }, width: 800, height: 600,
        marks, imageModelId: 'gpt-image-2', chatModelId: 'vision', imageGroup: 'auto', chatGroup: 'auto', resolution: '2K' };
}

describe('local edit target contracts', () => {
    it('numbers reference-bearing targets only and never includes unselected targets', () => {
        const plan = buildLocalEditPlan(fixture());
        expect(plan.references).toEqual([{ markId: '2', mode: 'material', imageNumber: 2 }, { markId: '4', mode: 'replaceImage', imageNumber: 3 }]);
        expect(plan.prompt).toContain('图1'); expect(plan.prompt).toContain('图3'); expect(plan.prompt).not.toContain('物体3');
        expect(plan.prompt).toContain('换成蓝色'); expect(plan.prompt).toContain('删除'); expect(plan.prompt).toContain('不复制材质球形状');
    });
    it('recomputes mapping after switching a mode without leaking its stored references', () => {
        const p = fixture(); p.marks[1].mode = 'remove';
        expect(buildLocalEditPlan(p).references).toEqual([{ markId: '4', mode: 'replaceImage', imageNumber: 2 }]);
    });
    it('validates required inputs before requesting a model', () => {
        const p = fixture(); p.marks[0].text = '  '; expect(localEditProblem(p)).toContain('修改描述');
        p.marks[0].mode = ''; p.marks[3].replacement = undefined; expect(() => buildLocalEditPlan(p)).toThrow('替换图');
        p.marks[3].mode = ''; p.marks[1].name = ''; expect(localEditProblem(p)).toContain('标记 2');
        p.marks = []; expect(localEditProblem(p)).toContain('标记目标');
    });
    it('merges recognition by marker id, handles missing targets, and preserves edits', () => {
        const p = fixture(); p.marks[1].texture = { url: 'wood.png' }; p.marks[1].material.metalness = 72;
        const result = parseLocalRecognition('```json\n' + JSON.stringify({ objects: [{ markerId: '2', candidates: [
            { level: 'background', objectName: '背景墙' }, { level: 'whole', objectName: '椅子', bbox: { x: .2, y: .2, width: .3, height: .4 } },
            { level: 'part', objectName: '椅子坐垫', materialName: '布料' },
        ] }] }) + '\n```', p.marks);
        expect(result[0].status).toBe('failed'); expect(result[1].name).toBe('椅子'); expect(result[1].mode).toBe('material');
        expect(result[1].texture).toEqual({ url: 'wood.png' }); expect(result[1].material.metalness).toBe(72);
        const part = chooseLocalCandidate(result[1], result[1].candidates[2]); expect(part.name).toBe('椅子坐垫'); expect(part.mode).toBe('material');
    });
    it('rejects invalid or duplicated recognition without changing the draft', () => {
        const p = fixture(), before = structuredClone(p);
        expect(() => parseLocalRecognition('nonsense', p.marks)).toThrow('格式');
        expect(() => parseLocalRecognition('{"objects":[{"markerId":"1"},{"markerId":"1"}]}', p.marks)).toThrow('重复');
        expect(p).toEqual(before);
    });
    it('clamps model boxes and material values; invalid values use safe defaults', () => {
        expect(normalizeLocalBox({ x: .8, y: -.1, width: .8, height: .4 })).toEqual({ x: .8, y: 0, width: 1 - .8, height: .4 });
        expect(normalizeLocalBox({ x: 0, y: 0, width: NaN, height: .5 })).toBeUndefined();
        const p = normalizeMaterial({ textureScale: 900, metalness: -20, roughness: NaN, color: 'invalid' });
        expect(p).toMatchObject({ textureScale: 300, metalness: 0, roughness: 50, color: '#c9c1b3' });
    });
    it('round trips targets and persistent asset references without serializing provider keys', () => {
        const p = fixture(); expect(parseLocalDraft(JSON.stringify(p))).toEqual(p);
        expect(parseLocalDraft('{"version":1}')).toBeNull(); expect(parseLocalDraft(JSON.stringify({ ...p, marks: [null] }))).toBeNull();
        expect(isCacheDirectoryContentKey('qiaodoumayi_local_edit_v1')).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_local_edit_v1_teaching')).toBe(true);
    });
    it('keeps the editable recipe when shared history compacts a completed result', () => {
        const recipe = fixture();
        const h: HistoryItem = { id: 'history', type: 'image', url: '', time: '', status: 'completed', progress: 100, modelName: 'gpt', studioTool: 'local-edit', localEditProject: recipe, _assetId: 'result' };
        expect(packHistoryForClosedPanelMemory([h])[0]).toMatchObject({ studioTool: 'local-edit', localEditProject: recipe, _assetId: 'result' });
    });
});
