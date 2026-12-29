import { describe, expect, it } from 'vitest';
import { mergeGenerationTerminalNode, mergeGenerationRunningNode } from '../generation/generationNodePatch';
import { writeNode } from './generationNodeWriteTestRuntime';

describe('generation node patch policy', () => {
    it('success clears stale error overlays while keeping output settings and live geometry', () => {
        const current = writeNode('a', { errorMsg: 'old failure', settings: { model: 'image', resolution: '4K', errorMsg: 'old', progress: 30 } });
        const next = mergeGenerationTerminalNode(current, { content: 'https://example.test/full.png', settings: { error: null, progress: 100 } });
        expect(next.errorMsg).toBeUndefined(); expect(next.settings?.errorMsg).toBeUndefined();
        expect(next).toMatchObject({ x: 10, y: 20, settings: { model: 'image', resolution: '4K', progress: 100 } });
        expect(current.errorMsg).toBe('old failure');
    });
    it('does not append invalid failure text to an output gallery', () => {
        const current = writeNode('a');
        const next = mergeGenerationTerminalNode(current, { content: 'request failed', errorMsg: 'offline', settings: { error: 'offline' } });
        expect(next.settings?.generatedImages).toBeUndefined();
        expect(next.errorMsg).toBe('offline');
    });
    it('ignores non-running/same-value progress and retains other node identities', () => {
        const current = writeNode('a', { settings: { progress: 10 } });
        expect(mergeGenerationRunningNode(current, { settings: { progress: 20 } }, false)).toBe(current);
        expect(mergeGenerationRunningNode(current, { settings: { progress: 10 } }, true)).toBe(current);
        expect(mergeGenerationRunningNode(current, { settings: { progress: 20 } }, true).settings?.progress).toBe(20);
    });
});
