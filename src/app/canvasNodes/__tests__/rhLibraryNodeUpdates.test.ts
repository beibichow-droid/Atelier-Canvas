import { describe, expect, it } from 'vitest';
import { upsertRhAppFromNode, upsertRhWorkflowFromNode, type RhAppNodeSaveData, type RhWorkflowNodeSaveData } from '../rhLibraryNodeUpdates';
import type { RhAppLibraryItem } from '../../../types';
const app: RhAppNodeSaveData = { webappId: 'same', webappName: '应用', covers: [{ url: 'cover' }], nodeInfoListTemplate: [{}], rhParamValues: { seed: '1' } };
const workflow: RhWorkflowNodeSaveData = { workflowId: 'same', customName: '', comfyEditableParams: [], rhComfyParamValues: { prompt: '工作流' }, comfyRawWorkflowJson: '{}', rhUseOverseas: true, rhComfyUploadPreviews: { image: 'https://example.test/a.png' } };

describe('RH node library commands', () => {
    it('creates an app with the exact payload references', () => {
        const [item] = upsertRhAppFromNode([], app, 42);
        expect(item).toEqual({ id: 'rh_app_same_42', type: 'app', webappId: 'same', webappName: '应用', covers: app.covers, nodeInfoListTemplate: app.nodeInfoListTemplate, rhParamValues: app.rhParamValues, createdAt: 42 });
        expect(item.nodeInfoListTemplate).toBe(app.nodeInfoListTemplate);
    });
    it('keeps app identity and order, accepting legacy untyped app entries', () => {
        const [first] = upsertRhAppFromNode([], app, 1);
        const legacy = { ...first, type: undefined };
        const other = { ...first, id: 'other', webappId: 'other' };
        const before = Object.freeze([Object.freeze(legacy), Object.freeze(other)]) as unknown as RhAppLibraryItem[];
        const after = upsertRhAppFromNode(before, { ...app, webappName: '新版' }, 99);
        expect(after.map(i => i.id)).toEqual([first.id, other.id]);
        expect(after[0].createdAt).toBe(1); expect(after[0].webappName).toBe('新版');
        expect(after[1]).toBe(other); expect(before[0].webappName).toBe('应用');
    });
    it('does not overwrite an equal-ID workflow when saving an app', () => {
        const before = upsertRhWorkflowFromNode([], workflow, 1);
        const after = upsertRhAppFromNode(before, app, 2);
        expect(after).toHaveLength(2); expect(after[0]).toBe(before[0]); expect(after[1].type).toBe('app');
        const updated = upsertRhAppFromNode(after, { ...app, webappName: '更新' }, 3);
        expect(updated).toHaveLength(2); expect(updated[0]).toBe(before[0]); expect(updated[1].createdAt).toBe(2);
    });
    it('does not overwrite an equal-ID app when saving a workflow', () => {
        const before = upsertRhAppFromNode([], app, 1);
        const after = upsertRhWorkflowFromNode(before, workflow, 2);
        expect(after).toHaveLength(2); expect(after[0]).toBe(before[0]);
        expect(after[1].webappName).toBe('工作流 same');
        expect(after[1].comfyRawWorkflowJson).toBe('{}');
        expect(after[1].rhComfyUploadPreviews).toBe(workflow.rhComfyUploadPreviews);
        expect(after[1].comfyEditableParams).toBe(workflow.comfyEditableParams);
    });
    it('updates workflow identity, name, previews and route without affecting siblings', () => {
        const before = upsertRhWorkflowFromNode(upsertRhAppFromNode([], app, 1), workflow, 2);
        const after = upsertRhWorkflowFromNode(before, { ...workflow, customName: '新版', rhUseOverseas: false }, 99);
        expect(after[0]).toBe(before[0]); expect(after[1].id).toBe(before[1].id);
        expect(after[1]).toMatchObject({ createdAt: 2, webappName: '新版', rhUseOverseas: false });
    });
    it('is deterministic if React replays the same updater', () => {
        expect(upsertRhAppFromNode([], app, 1)).toEqual(upsertRhAppFromNode([], app, 1));
        expect(upsertRhWorkflowFromNode([], workflow, 1)).toEqual(upsertRhWorkflowFromNode([], workflow, 1));
    });
});

