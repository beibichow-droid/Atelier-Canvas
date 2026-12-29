import { describe, expect, it } from 'vitest';
import { isChunkLoadError } from './lazyWithRetry';

describe('lazyWithRetry', () => {
    it('retries common Vite / network import failures', () => {
        expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module'))).toBe(true);
        expect(isChunkLoadError(new Error('Importing a module script failed'))).toBe(true);
        expect(isChunkLoadError(new Error('TypeError: boom'))).toBe(false);
    });
});
