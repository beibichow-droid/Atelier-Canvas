import { describe, expect, it } from 'vitest';
import {
    KLING_V25_TURBO_FAL_MODEL_ID,
    KLING_V26_FAL_MODEL_ID,
    KLING_V3_FAL_MODEL_ID,
    counterpartKlingMotionControlModel,
    isKlingFalMotionControlModel,
    resolveKlingMotionControlChannel,
    resolveKlingMotionControlModeToFalTier,
    resolveKlingVideoFalModelId,
} from '../klingVideoFal';
import { Z_IMAGE_TURBO_FAL_MODEL_ID } from '../zImageTurboFal';

describe('resolveKlingVideoFalModelId', () => {
    it('resolves known Kling Fal ids and model names', () => {
        expect(resolveKlingVideoFalModelId(KLING_V25_TURBO_FAL_MODEL_ID)).toBe(KLING_V25_TURBO_FAL_MODEL_ID);
        expect(resolveKlingVideoFalModelId(KLING_V26_FAL_MODEL_ID)).toBe(KLING_V26_FAL_MODEL_ID);
        expect(resolveKlingVideoFalModelId(KLING_V3_FAL_MODEL_ID)).toBe(KLING_V3_FAL_MODEL_ID);
        expect(resolveKlingVideoFalModelId('kling-video/v2.5-turbo/pro')).toBe(KLING_V25_TURBO_FAL_MODEL_ID);
    });

    it('does not swallow Z-Image Turbo Fal or other non-Kling *turbo*-fal ids', () => {
        expect(resolveKlingVideoFalModelId(Z_IMAGE_TURBO_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId('z-image-turbo-fal')).toBeNull();
        expect(resolveKlingVideoFalModelId('fal-ai/z-image/turbo')).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-o3-fal')).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-o3-standard-fal')).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-o1-fal')).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-o1-standard-fal')).toBeNull();
    });

    it('maps motion-control models between API and Fal, and clamps Fal 4K to pro', () => {
        expect(isKlingFalMotionControlModel(KLING_V3_FAL_MODEL_ID)).toBe(true);
        expect(isKlingFalMotionControlModel(KLING_V26_FAL_MODEL_ID)).toBe(true);
        expect(isKlingFalMotionControlModel(KLING_V25_TURBO_FAL_MODEL_ID)).toBe(false);
        expect(resolveKlingMotionControlChannel(KLING_V3_FAL_MODEL_ID)).toBe('fal');
        expect(resolveKlingMotionControlChannel('kling-v3')).toBe('platform');
        expect(counterpartKlingMotionControlModel('kling-v3', 'fal')).toBe(KLING_V3_FAL_MODEL_ID);
        expect(counterpartKlingMotionControlModel(KLING_V3_FAL_MODEL_ID, 'platform')).toBe('kling-v3');
        expect(counterpartKlingMotionControlModel('kling-video-v2-6', 'fal')).toBe(KLING_V26_FAL_MODEL_ID);
        expect(resolveKlingMotionControlModeToFalTier('std')).toBe('standard');
        expect(resolveKlingMotionControlModeToFalTier('pro')).toBe('pro');
        expect(resolveKlingMotionControlModeToFalTier('4k')).toBe('pro');
    });
});
