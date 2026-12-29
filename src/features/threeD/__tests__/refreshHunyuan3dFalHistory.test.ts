import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../../types';
import { recoverThreeDFalHistoryItem } from '../refreshHunyuan3dFalHistory';
import { openThreeDHistoryPreview } from '../openThreeDHistoryPreview';
import { closeThreeDOverlay, getThreeDOverlayState } from '../threeDOverlayStore';

const item = (patch: Partial<HistoryItem> = {}): HistoryItem => ({
    id: 'h1',
    type: '3d',
    url: '',
    prompt: 'a chair',
    time: '12:00:00',
    status: 'failed',
    progress: 0,
    modelName: 'Hunyuan 3D Pro - Fal',
    ...patch,
});

describe('recoverThreeDFalHistoryItem', () => {
    it('keeps history request id and path', () => {
        const recovered = recoverThreeDFalHistoryItem(
            item({
                remoteTaskId: 'req-history',
                falModelPath: 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d',
            }),
            { threeDFalRequestId: 'req-node', threeDFalModelPath: 'other' },
        );
        expect(recovered.remoteTaskId).toBe('req-history');
        expect(recovered.falModelPath).toBe('fal-ai/hunyuan-3d/v3.1/pro/text-to-3d');
    });

    it('recovers request id and path from the 3D node when history lost them', () => {
        const recovered = recoverThreeDFalHistoryItem(item(), {
            threeDFalRequestId: 'req-node',
            threeDFalModelPath: 'fal-ai/hunyuan-3d/v3.1/pro/image-to-3d',
            model: 'hunyuan-3d-pro-fal',
        });
        expect(recovered.remoteTaskId).toBe('req-node');
        expect(recovered.falModelPath).toBe('fal-ai/hunyuan-3d/v3.1/pro/image-to-3d');
        expect(recovered.apiConfig?.modelId).toBe('hunyuan-3d-pro-fal');
    });
});

describe('openThreeDHistoryPreview', () => {
    it('opens overlay from a completed 3D history card', () => {
        expect(openThreeDHistoryPreview(item())).toBe(false);
        expect(
            openThreeDHistoryPreview(
                item({
                    url: 'https://cdn.example.com/model.glb',
                    thumbnailUrl: 'https://cdn.example.com/thumb.png',
                }),
            ),
        ).toBe(true);
        expect(getThreeDOverlayState().isOpen).toBe(true);
        expect(getThreeDOverlayState().entry?.kind).toBe('asset-preview');
        closeThreeDOverlay();
    });
});
