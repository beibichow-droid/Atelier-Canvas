import { describe, expect, it } from 'vitest';
import { normalizeGenVideoModelSelection as normalize } from './normalizeGenVideoModelSelection';
import { SEEDANCE_20_FAL_MODEL_ID, SEEDANCE_20_FAST_FAL_MODEL_ID, SEEDANCE_20_MINI_FAL_MODEL_ID, SEEDANCE_25_FAL_MODEL_ID, SEEDANCE_25_FLASH_FAL_MODEL_ID } from '../../../config/api.constants';

describe('video model selection draft', () => {
    it('applies Fal Seedance 2.0 defaults without enabling explicitly disabled options', () => {
        const settings: Record<string, unknown> = { seedanceGenerateAudio: false, seedanceBitrateMode: 'high' };
        normalize(settings, SEEDANCE_20_FAL_MODEL_ID);
        expect(settings).toMatchObject({
            ratio: 'Auto',
            duration: '5s',
            resolution: '720p',
            seedanceGenerateAudio: false,
            seedanceBitrateMode: 'high',
        });
    });
    it('applies Fal Seedance 2.5 defaults without enabling explicitly disabled options', () => {
        const settings: Record<string, unknown> = { seedanceGenerateAudio: false, seedanceBitrateMode: 'high' };
        normalize(settings, SEEDANCE_25_FAL_MODEL_ID);
        expect(settings).toMatchObject({
            ratio: 'Auto',
            duration: '8s',
            resolution: '720p',
            seedanceGenerateAudio: false,
            seedanceBitrateMode: 'high',
        });
    });
    it('applies Fal Seedance 2.0 Mini defaults without enabling explicitly disabled options', () => {
        const settings: Record<string, unknown> = { seedanceGenerateAudio: false, resolution: '1080p' };
        normalize(settings, SEEDANCE_20_MINI_FAL_MODEL_ID);
        expect(settings).toMatchObject({
            ratio: 'Auto',
            duration: '自适应',
            resolution: '720p',
            seedanceGenerateAudio: false,
        });
        expect(settings).not.toHaveProperty('seedanceBitrateMode');
    });
    it('applies Fal Seedance 2.0 Flash defaults without enabling explicitly disabled options', () => {
        const settings: Record<string, unknown> = { seedanceGenerateAudio: false, seedanceBitrateMode: 'high' };
        normalize(settings, SEEDANCE_20_FAST_FAL_MODEL_ID);
        expect(settings).toMatchObject({
            ratio: 'Auto',
            duration: '自适应',
            resolution: '720p',
            seedanceGenerateAudio: false,
            seedanceBitrateMode: 'high',
        });
    });
    it('applies Fal Seedance 2.5 Flash defaults without enabling explicitly disabled options', () => {
        const settings: Record<string, unknown> = { seedanceGenerateAudio: false, seedanceBitrateMode: 'high', resolution: '1080p' };
        normalize(settings, SEEDANCE_25_FLASH_FAL_MODEL_ID);
        expect(settings).toMatchObject({
            ratio: 'Auto',
            duration: '自适应',
            resolution: '720p',
            seedanceGenerateAudio: false,
            seedanceBitrateMode: 'high',
        });
    });
    it('retains current CLI parameters ahead of remembered values', () => {
        const settings = { ratio: '16:9', duration: '5s', resolution: '720p' };
        normalize(settings, 'jimeng-cli-seedance2.0', { videoDuration: 10, videoResolution: '1080P' });
        expect(settings.duration).toBe('5s');
        expect(settings.resolution).toBe('720P');
    });
    it('uses CLI memory for absent values without changing memory', () => {
        const memory = Object.freeze({ videoDuration: 5, videoResolution: '720p' });
        const settings: Record<string, unknown> = {};
        normalize(settings, 'jimeng-cli-seedance2.0', memory);
        expect(settings).toMatchObject({ duration: '5s', resolution: '720P', ratio: '16:9' });
    });
    it('retains explicit Wan audio flags and restores prime only when missing', () => {
        const settings: Record<string, unknown> = { wanAudio: false, wan30Prime: false };
        normalize(settings, 'wan-3.0', { wan30Prime: true });
        expect(settings).toMatchObject({ wanAudio: false, wan30Prime: false, duration: '5s' });
    });
    it('leaves unknown model drafts unchanged', () => {
        const settings = { ratio: 'custom', duration: 'custom', resolution: 'custom' };
        normalize(settings, 'unknown');
        expect(settings).toEqual({ ratio: 'custom', duration: 'custom', resolution: 'custom' });
    });
});
