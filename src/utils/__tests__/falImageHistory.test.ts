import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import {
    isFalImageHistoryItem,
    recoverFalImageHistoryItem,
    resolveFalImageHistoryModelPath,
} from '../falImageHistory';
import { MAI_IMAGE_25_PRO_FAL_API_PATH } from '../maiImage25ProFal';

const item = (patch: Partial<HistoryItem> = {}): HistoryItem => ({
    id: 'h1',
    type: 'image',
    url: '',
    prompt: 'a scene',
    time: '12:45:07',
    status: 'failed',
    progress: 0,
    modelName: 'MAI Image 2.5 Pro - Fal',
    ...patch,
});

describe('falImageHistory', () => {
    it('recognizes MAI Image Fal cards by label even without model id', () => {
        expect(isFalImageHistoryItem(item())).toBe(true);
        expect(isFalImageHistoryItem(item({ type: 'video', modelName: 'Kling - Fal' }))).toBe(false);
        expect(isFalImageHistoryItem(item({ type: 'image', modelName: 'Nano Banana' }))).toBe(false);
    });

    it('resolves MAI Image Fal poll path from label or model id', () => {
        expect(resolveFalImageHistoryModelPath(item())).toBe(MAI_IMAGE_25_PRO_FAL_API_PATH);
        expect(
            resolveFalImageHistoryModelPath(
                item({
                    modelName: 'other',
                    apiConfig: { modelId: 'mai-image-2.5-pro-fal', baseUrl: '', apiKey: '' },
                }),
            ),
        ).toBe(MAI_IMAGE_25_PRO_FAL_API_PATH);
    });

    it('recovers request id from the painting node', () => {
        const recovered = recoverFalImageHistoryItem(item(), {
            falImageRequestId: 'req-mai',
            falImageModelPath: MAI_IMAGE_25_PRO_FAL_API_PATH,
        });
        expect(recovered.remoteTaskId).toBe('req-mai');
        expect(recovered.falModelPath).toBe(MAI_IMAGE_25_PRO_FAL_API_PATH);
    });
});
