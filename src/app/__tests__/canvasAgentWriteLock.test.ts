import { describe, expect, it } from 'vitest';
import {
    beginCanvasAgentWrite,
    clearCanvasAgentDocumentPending,
    endCanvasAgentWrite,
    isCanvasAgentDocumentLive,
    isCanvasAgentWriting,
    markCanvasAgentDocumentPending,
    resetCanvasAgentWriteForTests,
} from '../canvasAgent/canvasAgentWriteLock';

describe('canvas agent write lock', () => {
    it('nests begin/end and only unlocks at zero', () => {
        resetCanvasAgentWriteForTests();
        expect(isCanvasAgentWriting()).toBe(false);
        beginCanvasAgentWrite();
        beginCanvasAgentWrite();
        expect(isCanvasAgentWriting()).toBe(true);
        expect(isCanvasAgentDocumentLive()).toBe(false);
        endCanvasAgentWrite();
        expect(isCanvasAgentWriting()).toBe(true);
        endCanvasAgentWrite();
        expect(isCanvasAgentWriting()).toBe(false);
        endCanvasAgentWrite();
        expect(isCanvasAgentWriting()).toBe(false);
    });

    it('keeps document refs frozen while a deferred publish is pending', () => {
        resetCanvasAgentWriteForTests();
        markCanvasAgentDocumentPending();
        expect(isCanvasAgentDocumentLive()).toBe(false);
        clearCanvasAgentDocumentPending();
        expect(isCanvasAgentDocumentLive()).toBe(true);
    });
});
