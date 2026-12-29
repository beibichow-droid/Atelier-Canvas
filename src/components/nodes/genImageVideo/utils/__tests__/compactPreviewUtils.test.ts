import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../../../types';
import {
    shouldShowGenNodeFailureBanner,
    shouldSuppressGenNodeErrorForLatestHistory,
} from '../compactPreviewUtils';

const failedVideoNode = {
    id: 'video-1',
    errorMsg: '无法读取参考视频时长，请确认文件为有效视频后重试',
    isGenerating: false,
    settings: {},
} as Pick<CanvasNode, 'id' | 'errorMsg' | 'isGenerating' | 'settings'>;

describe('shouldSuppressGenNodeErrorForLatestHistory', () => {
    it('hides leftover node errors after a later successful callback', () => {
        expect(shouldSuppressGenNodeErrorForLatestHistory('completed')).toBe(true);
        expect(shouldSuppressGenNodeErrorForLatestHistory('generating')).toBe(true);
        expect(shouldSuppressGenNodeErrorForLatestHistory('failed')).toBe(false);
        expect(shouldSuppressGenNodeErrorForLatestHistory(undefined)).toBe(false);
    });
});

describe('shouldShowGenNodeFailureBanner', () => {
    it('still shows the failure overlay when the latest history item is failed', () => {
        const { show, message } = shouldShowGenNodeFailureBanner(failedVideoNode, {
            latestHistoryStatus: 'failed',
            latestFailedHistoryError: failedVideoNode.errorMsg,
        });
        expect(show).toBe(true);
        expect(message).toContain('无法读取参考视频时长');
    });

    it('does not keep the failure overlay after production history has a completed video', () => {
        const { show, message } = shouldShowGenNodeFailureBanner(failedVideoNode, {
            latestHistoryStatus: 'completed',
        });
        expect(show).toBe(false);
        expect(message).toBe('');
    });
});
