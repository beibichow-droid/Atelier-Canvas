import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clearAllKlingCallbacks,
    getKlingCallbackRegistryStatus,
    handleKlingCallback,
    registerKlingCallback,
} from '../klingCallbackService';

describe('klingCallbackService memory bounds', () => {
    beforeEach(() => clearAllKlingCallbacks());

    it('releases a registered handler after terminal success', () => {
        const handler = vi.fn();
        registerKlingCallback('task-1', handler);
        handleKlingCallback({
            task_id: 'task-1',
            task_status: 'succeed',
            created_at: 1,
            updated_at: 2,
            task_result: { videos: [{ id: 'v1', url: 'https://example.com/v.mp4', duration: '5' }] },
        });

        expect(handler).toHaveBeenCalledTimes(1);
        expect(getKlingCallbackRegistryStatus()).toEqual({ handlers: 0, pending: 0 });
    });

    it('bounds callbacks that arrive before their handler', () => {
        for (let index = 0; index < 300; index += 1) {
            handleKlingCallback({
                task_id: `task-${index}`,
                task_status: 'failed',
                created_at: index,
                updated_at: index,
            });
        }
        expect(getKlingCallbackRegistryStatus()).toEqual({ handlers: 0, pending: 256 });
    });
});
