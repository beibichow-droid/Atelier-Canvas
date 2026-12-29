import { describe, expect, it } from 'vitest';
import {
    enqueueAutosaveWrite,
    isAutosaveCapacityError,
    resetAutosaveWriteQueueForTests,
} from '../autosaveWriteQueue';

describe('autosave write queue', () => {
    it('keeps later writes running after an earlier write fails', async () => {
        resetAutosaveWriteQueueForTests();
        const order: string[] = [];
        const first = enqueueAutosaveWrite(async () => {
            order.push('first');
            throw new Error('disk');
        });
        const second = enqueueAutosaveWrite(async () => {
            order.push('second');
            return 'ok';
        });
        await expect(first).rejects.toThrow('disk');
        await expect(second).resolves.toBe('ok');
        expect(order).toEqual(['first', 'second']);
    });

    it('recognizes quota failures', () => {
        const quota = new Error('quota');
        quota.name = 'QuotaExceededError';
        expect(isAutosaveCapacityError(quota)).toBe(true);
        expect(isAutosaveCapacityError(new Error('ENOSPC: no space left'))).toBe(true);
        expect(isAutosaveCapacityError(new Error('network down'))).toBe(false);
    });
});
