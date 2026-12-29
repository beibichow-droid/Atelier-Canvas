import { describe, expect, it, vi } from 'vitest';
import { BoundedLruCache } from '../boundedLruCache';

describe('BoundedLruCache', () => {
    it('evicts the least recently used entry beyond maxEntries', () => {
        const evicted: string[] = [];
        const cache = new BoundedLruCache<number>({ maxEntries: 2, onEvict: (k) => evicted.push(k) });
        cache.set('a', 1);
        cache.set('b', 2);
        cache.get('a');
        cache.set('c', 3);
        expect(cache.has('a')).toBe(true);
        expect(cache.has('b')).toBe(false);
        expect(evicted).toEqual(['b']);
    });

    it('evicts by total weight and refuses a single oversized entry', () => {
        const onEvict = vi.fn();
        const cache = new BoundedLruCache<{ n: number }>({
            maxEntries: 10, maxWeight: 10, weigh: (v) => v.n, onEvict,
        });
        cache.set('a', { n: 6 });
        cache.set('b', { n: 6 });
        expect(cache.has('a')).toBe(false);
        expect(cache.has('b')).toBe(true);
        cache.set('huge', { n: 11 });
        expect(cache.has('huge')).toBe(false);
        expect(cache.has('b')).toBe(true);
        expect(onEvict).toHaveBeenCalledTimes(2);
    });

    it('calls onEvict for a replaced value but not when re-setting the same value', () => {
        const onEvict = vi.fn();
        const cache = new BoundedLruCache<string>({ maxEntries: 5, onEvict });
        cache.set('k', 'v1');
        cache.set('k', 'v1');
        expect(onEvict).not.toHaveBeenCalled();
        cache.set('k', 'v2');
        expect(onEvict).toHaveBeenCalledWith('k', 'v1');
        expect(cache.get('k')).toBe('v2');
    });
});
