import { describe, expect, it } from 'vitest';
import Zip from 'jszip';
import { actionAtFrame, actionsFor, actionsWithPoses, buildAnimationData, buildGodotZip, buildSpriteFramesTres, composeHd2dSheet, frameRect, hd2dPrompt, parseHd2dDraft, quantizePixels, removeKeyedBackground, sliceFrame } from './hd2dCharacter';
import type { ProcessImage } from '../gameImageProcess/gameImageProcess';

const solid = (width: number, height: number, rgba: number[]): ProcessImage => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
    return { data, width, height };
};

describe('标准 HD2D 角色布局', () => {
    it('固定两套尺寸，384 版 10 个动作并在导出时补 20 个单帧姿态', () => {
        expect(actionsFor(384, 832)).toHaveLength(10);
        expect(actionsFor(384, 832).find(action => action.label === '使用道具')).toEqual({ label: '使用道具', row: 0, column: 4, frames: 2 });
        expect(actionsFor(640, 896).find(action => action.label === '重锤攻击')?.frames).toBe(10);
        expect(actionsFor(640, 896).find(action => action.label === '斧头准备')?.frames).toBe(3);
        const posed = actionsWithPoses(384, 832);
        expect(posed).toHaveLength(30);
        expect(posed.filter(action => action.frames === 1)).toHaveLength(20);
        expect(actionsWithPoses(640, 896)).toHaveLength(14);
        for (const action of posed) expect(action.column + action.frames).toBeLessThanOrEqual(6);
        for (const action of actionsFor(640, 896)) expect(action.column + action.frames).toBeLessThanOrEqual(10);
    });
    it('切帧对帧序号取模，负数回到最后一帧，使用道具从第 4 列开始', () => {
        const idle = { label: '待机', row: 5, column: 0, frames: 6 };
        expect(frameRect(idle, 0)).toMatchObject({ x: 0, y: 320 });
        expect(frameRect(idle, -1).x).toBe(320);
        expect(frameRect(idle, 6).x).toBe(0);
        expect(frameRect({ label: '使用道具', row: 0, column: 4, frames: 2 }, 0).x).toBe(256);
        const actions = actionsFor(384, 832);
        expect(actionAtFrame(actions, 6)).toEqual({ action: 1, frame: 0 });
        expect(actionAtFrame(actions, 7, 4)).toEqual({ action: 4, frame: 1 });
    });
    it('提示词把每一格的动作和帧数写死', () => {
        const prompt = hd2dPrompt(parseHd2dDraft(JSON.stringify({ description: '森林信使', size: 'standard' })));
        expect(prompt).toContain('384×832');
        expect(prompt).toContain('使用道具 第 1 帧');
        expect(prompt).toContain('森林信使');
        expect(prompt).toContain('第 12 行');
    });
    it('按所选底色去背，并压到有限色', () => {
        const image = solid(2, 1, [0, 0, 0, 0]);
        image.data.set([0, 255, 0, 255, 20, 40, 80, 255]);
        const keyed = removeKeyedBackground(image, '#00ff00', 8);
        expect(keyed.data[3]).toBe(0);
        expect(keyed.data[7]).toBe(255);
        const quantized = quantizePixels(solid(2, 2, [10, 20, 30, 255]), 2);
        expect(new Set([quantized.data[0], quantized.data[4], quantized.data[8]]).size).toBe(1);
    });
    it('最近邻对齐到标准尺寸后，攻击第 3 帧落在 (128, 64)', () => {
        const source = solid(32, 32, [255, 0, 0, 255]);
        const sheet = composeHd2dSheet(source, { size: 'standard', matte: { mode: 'off', color: '#00ff00', tolerance: 0, quantize: false, colors: 32 } });
        expect(sheet.width).toBe(384); expect(sheet.height).toBe(832);
        const attack = actionsFor(384, 832).find(action => action.label === '攻击')!;
        expect(frameRect(attack, 2)).toMatchObject({ x: 128, y: 64 });
        expect(sliceFrame(sheet, attack, 2).data[0]).toBe(255);
    });
    it('Godot 工程包含 30 个动画、73 帧，以及可导入的 8 个文件', async () => {
        const data = buildAnimationData(384, 832);
        expect(data.animations).toHaveLength(30);
        expect(data.animations.reduce((sum, anim) => sum + anim.frames.length, 0)).toBe(73);
        expect(data.pivot).toEqual({ x: 32, y: 64 });
        const tres = buildSpriteFramesTres(data);
        expect(tres.match(/type="AtlasTexture"/g)).toHaveLength(73);
        expect(tres).toContain('Rect2(128, 64, 64, 64)');
        expect(tres).toContain('Rect2(256, 0, 64, 64)');
        const zip = await Zip.loadAsync(await buildGodotZip(new Blob([new Uint8Array([1, 2, 3])]), 384, 832).then(blob => blob.arrayBuffer()));
        expect(Object.keys(zip.files).sort()).toEqual(['README.txt', 'animations.json', 'character.png', 'character.tscn', 'character_frames.tres', 'main.gd', 'main.tscn', 'project.godot']);
        expect(await zip.file('project.godot')!.async('string')).toContain('标准 HD2D 角色');
        expect(await zip.file('character.tscn')!.async('string')).toContain('animation = &"待机"');
    });
});
