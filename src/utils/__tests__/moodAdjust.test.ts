import { describe, expect, it } from 'vitest';
import {
    addMoodFaceFromBox,
    applyMoodPoint,
    buildMoodAdjustPrompt,
    DEFAULT_MOOD_ADJUST_SETTINGS,
    isMoodAdjustActive,
    mapObjectFitRect,
    moodToExpression,
    nearestMoodPreset,
    normalizeMoodAdjustSettings,
    pixelBBoxToDisplayRect,
} from '../moodAdjust';

describe('moodAdjust', () => {
    it('maps pad axes: left亲近 / right疏离 / up激动 / down平静', () => {
        expect(moodToExpression(0, 0)).toBe('中性');
        expect(moodToExpression(0, 0.9)).toBe('激动');
        expect(moodToExpression(0, -0.9)).toBe('平静');
        expect(moodToExpression(-0.9, 0)).toBe('亲近');
        expect(moodToExpression(0.9, 0)).toBe('疏离');
        expect(moodToExpression(0.2, 0.3)).toBe('偏激动');
    });

    it('snaps nearby points onto 淡然自若', () => {
        expect(nearestMoodPreset(-0.1, -0.15)?.name).toBe('淡然自若');
        expect(applyMoodPoint(-0.1, -0.15).presetName).toBe('淡然自若');
    });

    it('assembles the official mood template without filling a user prompt box', () => {
        const prompt = buildMoodAdjustPrompt();
        expect(prompt).toContain('以参考图一（原图）为主参考图');
        expect(prompt).toContain('设置成淡然自若表情');
        expect(prompt).toContain('保持人物身份');
        expect(isMoodAdjustActive(undefined)).toBe(false);
        expect(normalizeMoodAdjustSettings(undefined).faces[0].name).toBe(
            DEFAULT_MOOD_ADJUST_SETTINGS.faces[0].name,
        );
    });

    it('writes one clause per role', () => {
        const prompt = buildMoodAdjustPrompt({
            faces: [
                { id: 'a', name: '角色1', x: 0, y: 0.9, presetName: '' },
                { id: 'b', name: '角色2', x: 0.9, y: 0, presetName: '疏离冷淡' },
            ],
            selectedFaceId: 'b',
        });
        expect(prompt).toContain('第1个角色设置成激动表情');
        expect(prompt).toContain('第2个角色设置成疏离冷淡表情');
    });

    it('uses official face-coordinate clauses after analysis', () => {
        const prompt = buildMoodAdjustPrompt({
            faces: [
                {
                    id: 'a',
                    name: '角色1',
                    x: -0.1,
                    y: -0.15,
                    presetName: '淡然自若',
                    bbox: { x: 280, y: 250, w: 100, h: 110 },
                },
            ],
        });
        expect(prompt).toContain('第1个人脸参考图的坐标是(280,250,100×110)设置成淡然自若表情');
    });

    it('maps cover-fit face boxes onto the cropped display', () => {
        const cover = mapObjectFitRect('cover', 100, 100, 200, 100);
        expect(cover).toEqual({ left: -50, top: 0, width: 200, height: 100 });
        expect(pixelBBoxToDisplayRect({ x: 50, y: 0, w: 50, h: 50 }, 200, 100, 100, 100)).toEqual({
            left: 0,
            top: 0,
            width: 50,
            height: 50,
        });
    });

    it('replaces the placeholder role when the first box is drawn', () => {
        const next = addMoodFaceFromBox(undefined, { x: 10, y: 20, w: 80, h: 90 }, 800, 600);
        expect(next.faces).toHaveLength(1);
        expect(next.faces[0].bbox).toEqual({ x: 10, y: 20, w: 80, h: 90 });
        expect(next.imageWidth).toBe(800);
    });
});
