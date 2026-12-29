import { describe, expect, it, vi } from 'vitest';
import {
    pruneReferenceKeySet,
    pruneReferenceObjectUrlMap,
    pruneReferenceThumbRecord,
    releaseStaleReferenceObjectUrl,
} from '../referenceStripMemory';

describe('referenceStripMemory', () => {
    it('keeps active mappings and revokes only owned inactive object URLs', () => {
        const revoke = vi.fn();
        const owned = new Set(['blob:active', 'blob:inactive']);
        const previous = new Map([
            ['remote:active', 'blob:active'],
            ['remote:inactive', 'blob:inactive'],
            ['remote:borrowed', 'blob:borrowed'],
        ]);

        const next = pruneReferenceObjectUrlMap(
            previous,
            new Set(['remote:active']),
            owned,
            revoke,
        );

        expect([...next]).toEqual([['remote:active', 'blob:active']]);
        expect([...owned]).toEqual(['blob:active']);
        expect(revoke).toHaveBeenCalledTimes(1);
        expect(revoke).toHaveBeenCalledWith('blob:inactive');
    });

    it('preserves collection identity when every item remains active', () => {
        const mapping = new Map([['remote:active', 'blob:active']]);
        const thumbs = { 'remote:active': 'data:image/webp;base64,thumb' };
        const active = new Set(['remote:active']);

        expect(pruneReferenceObjectUrlMap(mapping, active, new Set(), vi.fn())).toBe(mapping);
        expect(pruneReferenceThumbRecord(thumbs, active)).toBe(thumbs);
    });

    it('prunes thumbnail records and ready/inflight keys to active references', () => {
        const active = new Set(['active']);
        const keys = new Set(['active', 'inactive']);

        expect(pruneReferenceThumbRecord({ active: 'a', inactive: 'b' }, active)).toEqual({
            active: 'a',
        });
        pruneReferenceKeySet(keys, active);
        expect([...keys]).toEqual(['active']);
    });

    it('releases a stale async object URL at most once', () => {
        const revoke = vi.fn();
        const owned = new Set(['blob:stale']);

        releaseStaleReferenceObjectUrl('blob:stale', owned, revoke);
        releaseStaleReferenceObjectUrl('blob:stale', owned, revoke);

        expect(revoke).toHaveBeenCalledTimes(1);
        expect(revoke).toHaveBeenCalledWith('blob:stale');
        expect(owned.size).toBe(0);
    });
});
