import { describe, expect, it } from 'vitest';
import {
    isMaiImage25ProFalModel,
    MAI_IMAGE_25_PRO_FAL_API_PATH,
    MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH,
    MAI_IMAGE_25_PRO_FAL_MODEL_ID,
    clampMaiImage25ProFalBatch,
    canonicalizeMaiImage25ProFalRatio,
    normalizeMaiImage25ProFalNodeSettings,
    pickMaiImage25ProFalRatio,
    resolveMaiImage25ProFalAspectRatio,
    shouldFitMaiImage25ProFalReferenceImage,
} from '../maiImage25ProFal';

describe('maiImage25ProFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isMaiImage25ProFalModel(MAI_IMAGE_25_PRO_FAL_MODEL_ID)).toBe(true);
        expect(isMaiImage25ProFalModel('muse-image-fal')).toBe(false);
        expect(isMaiImage25ProFalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(MAI_IMAGE_25_PRO_FAL_API_PATH).toBe('microsoft/mai-image-2.5-pro');
        expect(MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH).toBe('microsoft/mai-image-2.5-pro/edit');
    });

    it('sends auto aspect_ratio for Auto so MAI matches input or decides', () => {
        expect(resolveMaiImage25ProFalAspectRatio('Auto')).toBe('auto');
        expect(resolveMaiImage25ProFalAspectRatio('auto')).toBe('auto');
        expect(resolveMaiImage25ProFalAspectRatio('')).toBe('auto');
        expect(resolveMaiImage25ProFalAspectRatio('16:9')).toBe('16:9');
        expect(resolveMaiImage25ProFalAspectRatio('2:3')).toBe('2:3');
        expect(resolveMaiImage25ProFalAspectRatio('21:9')).toBe('auto');
        expect(resolveMaiImage25ProFalAspectRatio('16.9')).toBe('16:9');
        expect(resolveMaiImage25ProFalAspectRatio('16：9')).toBe('16:9');
        expect(resolveMaiImage25ProFalAspectRatio('16/9')).toBe('16:9');
        expect(canonicalizeMaiImage25ProFalRatio('9.16')).toBe('9:16');
        expect(pickMaiImage25ProFalRatio('Auto', '16:9')).toBe('16:9');
        expect(shouldFitMaiImage25ProFalReferenceImage('16:9')).toBe(true);
        expect(shouldFitMaiImage25ProFalReferenceImage('Auto')).toBe(false);
    });

    it('normalizes ratio, format, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12 };
        normalizeMaiImage25ProFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.gptImageOutputFormat).toBe('png');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
        expect(clampMaiImage25ProFalBatch(0, 2)).toBe(2);
        expect(clampMaiImage25ProFalBatch('3')).toBe(3);
    });
});
