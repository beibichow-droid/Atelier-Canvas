import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { genModelSettingsPatch } from './genModelSettingsPatch';
const video: CanvasNode = { id: 'n', type: 'gen-video', x: 0, y: 0, width: 100, height: 100, settings: {} };
describe('generation model compatibility patch', () => {
    it('merges frame cleanup and MiniMax defaults into one patch', () => {
        const node = { ...video, settings: { model: 'minimax-h3', veoFramesMode: true, duration: '30s', resolution: '1080P', prompt: 'keep' } };
        expect(genModelSettingsPatch(node, 'minimax-h3')).toEqual({ veoFramesMode: false, duration: '5s', resolution: '2K' });
        expect(node.settings.veoFramesMode).toBe(true);
    });
    it('keeps supported MiniMax values and is idempotent', () => {
        expect(genModelSettingsPatch({ ...video, settings: { duration: '5s', resolution: '768P' } }, 'minimax-h3')).toBeNull();
        expect(genModelSettingsPatch({ ...video, settings: { duration: '30s', resolution: '2K' } }, 'minimax-h3-metaso')).toEqual({ duration: '5s' });
        expect(genModelSettingsPatch({ ...video, settings: { duration: '30s', resolution: '1080p' } }, 'minimax-h3-metaso')).toBeNull();
        expect(genModelSettingsPatch({ ...video, settings: { duration: '8s', resolution: '768P', veoFramesMode: true } }, 'minimax-h3-metaso')).toBeNull();
    });
    it('keeps H3 Max Fal camera-controls 1080P', () => {
        expect(genModelSettingsPatch(
            { ...video, settings: { model: 'minimax-h3-max-fal', duration: '5s', resolution: '1080P', h3MaxFalCameraControls: true } },
            'minimax-h3-max-fal',
        )).toBeNull();
    });
    it('keeps H3 Max Fal lipsync 2K', () => {
        expect(genModelSettingsPatch(
            { ...video, settings: { model: 'minimax-h3-max-fal', duration: '5s', resolution: '2K', h3MaxFalLipSync: true } },
            'minimax-h3-max-fal',
        )).toBeNull();
    });
    it('does not normalize other model durations', () => {
        expect(genModelSettingsPatch({ ...video, settings: { duration: '30s', resolution: '1080P' } }, 'unknown-model')).toBeNull();
    });
    it('keeps H3 Max Fal reframe 1080P', () => {
        expect(genModelSettingsPatch(
            { ...video, settings: { model: 'minimax-h3-max-fal', duration: '5s', resolution: '1080P', ratio: '9:21', h3MaxFalReframe: true } },
            'minimax-h3-max-fal',
        )).toBeNull();
    });
    it('clears H3 Max Fal camera UI flags when leaving that model', () => {
        expect(genModelSettingsPatch(
            { ...video, settings: { h3MaxFalCameraControls: true, h3MaxFalTurbo: true, h3MaxFalDirector: true, h3MaxFalLipSync: true, h3MaxFalReframe: true } },
            'grok-3-fal',
        )).toEqual({
            h3MaxFalCameraControls: false,
            h3MaxFalTurbo: false,
            h3MaxFalDirector: false,
            h3MaxFalLipSync: false,
            h3MaxFalReframe: false,
        });
    });
    it('does not apply video parameter rules to image nodes', () => {
        expect(genModelSettingsPatch({ ...video, type: 'gen-image', settings: { veoFramesMode: true } }, 'minimax-h3')).toBeNull();
    });
    it('migrates the legacy Jimeng model without carrying unrelated settings', () => {
        expect(genModelSettingsPatch({ ...video, settings: { model: 'jimeng-cli-seedance2.0-mini', prompt: 'keep' } }, 'jimeng-cli-seedance2.0mini'))
            .toEqual({ model: 'jimeng-cli-seedance2.0mini', resolution: '720P', ratio: '16:9' });
    });
});
