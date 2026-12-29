import { describe, expect, it } from 'vitest';
import { injectLocalSkillCanvasInputImagePath, materializeWorkspaceCanvasPayload } from '../localSkillCanvasDrop';

describe('injectLocalSkillCanvasInputImagePath', () => {
    const viewed = 'C:/Users/zxyew/Desktop/\u672c\u5730\u6d4b\u8bd5/\u6865\u8c46\u9ebb\u8863\u753b\u5e03V3.5.1.jpg';

    it('fills an empty input-image node with the last viewed local image', () => {
        expect(
            injectLocalSkillCanvasInputImagePath({ type: 'input-image', nodeName: '\u5bfc\u5165\u53c2\u8003\u56fe' }, viewed),
        ).toEqual({
            type: 'input-image',
            nodeName: '\u5bfc\u5165\u53c2\u8003\u56fe',
            path: viewed,
        });
    });

    it('replaces a folder path with the last viewed image file', () => {
        expect(
            injectLocalSkillCanvasInputImagePath(
                { type: 'input-image', path: 'C:/Users/zxyew/Desktop/\u672c\u5730\u6d4b\u8bd5' },
                viewed,
            ).path,
        ).toBe(viewed);
    });

    it('keeps an explicit image file path', () => {
        const path = 'E:/\u5e72\u6d3b/ref.png';
        expect(injectLocalSkillCanvasInputImagePath({ type: 'input-image', path }, viewed).path).toBe(path);
    });

    it('does not override chat attachment imageIndex', () => {
        expect(
            injectLocalSkillCanvasInputImagePath({ type: 'input-image', imageIndex: 1 }, viewed).path,
        ).toBeUndefined();
    });

    it('fills an empty video-input node with the last viewed local video', () => {
        const clip = 'E:/干活/ref.mp4';
        expect(injectLocalSkillCanvasInputImagePath({ type: 'video-input' }, viewed, clip).path).toBe(clip);
    });

    it('does not put an image path onto video-input', () => {
        expect(injectLocalSkillCanvasInputImagePath({ type: 'video-input' }, viewed).path).toBeUndefined();
    });
});

describe('materializeWorkspaceCanvasPayload', () => {
    it('places a remote image by its url and does not mark it uploading', async () => {
        const result = await materializeWorkspaceCanvasPayload('C:/ws', 'create_node', { type: 'input-image', path: 'https://cdn.example.com/a.png' });
        expect(result.content).toBe('https://cdn.example.com/a.png');
        expect(result.path).toBeUndefined();
        expect(result.settings).toMatchObject({ _ossUrlOnlyMode: true, _ossUploading: false, _ossRemoteUrl: 'https://cdn.example.com/a.png' });
    });

    it('rejects a folder instead of an image file', async () => {
        await expect(materializeWorkspaceCanvasPayload('C:/ws', 'create_node', { type: 'input-image', path: '角色/岛主' })).rejects.toThrow('文件夹');
    });

    it('does not read files for a video generation node', async () => {
        const payload = { type: 'gen-video', model: 'seedance', prompt: '镜头' };
        await expect(materializeWorkspaceCanvasPayload('C:/ws', 'create_node', payload)).resolves.toEqual(payload);
    });
});
