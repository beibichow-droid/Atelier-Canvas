import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    compactStructuralString,
    computeNodesStructuralSignature,
    invalidateNodeStructuralSignatureCache,
    isGeneratingUiOnlyNodeDiff,
    isPromptOnlyNodeChange,
} from '../nodesStructuralVersion';

function node(overrides: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'n1',
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 320,
        height: 180,
        prompt: 'a cat',
        settings: { model: 'nano' },
        ...overrides,
    } as CanvasNode;
}

describe('isGeneratingUiOnlyNodeDiff', () => {
    it('treats isGenerating / progress / error flips as UI-only', () => {
        const current = node();
        const next = node({
            isGenerating: true,
            errorMsg: undefined,
            settings: {
                model: 'nano',
                isGenerating: true,
                progress: 0,
                error: null,
            },
        });
        expect(isGeneratingUiOnlyNodeDiff(current, next)).toBe(true);
    });

    it('does not treat content or prompt changes as UI-only', () => {
        const current = node();
        expect(
            isGeneratingUiOnlyNodeDiff(
                current,
                node({ isGenerating: true, content: 'https://example.com/a.png' }),
            ),
        ).toBe(false);
        expect(
            isGeneratingUiOnlyNodeDiff(current, node({ prompt: 'a dog', isGenerating: true })),
        ).toBe(false);
    });
});

describe('isPromptOnlyNodeChange', () => {
    it('accepts a prompt-only edit', () => {
        const current = node();
        expect(isPromptOnlyNodeChange(current, { ...current, prompt: 'a dog' })).toBe(true);
    });

    it('rejects prompt edits combined with structural changes', () => {
        const current = node();
        expect(
            isPromptOnlyNodeChange(current, { ...current, prompt: 'a dog', x: 12 }),
        ).toBe(false);
        expect(isPromptOnlyNodeChange(current, current)).toBe(false);
    });
});

describe('computeNodesStructuralSignature', () => {
    it('does not retain giant data URLs or JSON payloads in the signature string', () => {
        invalidateNodeStructuralSignatureCache();
        const huge = `data:application/json;base64,${'A'.repeat(80_000)}`;
        const n = node({
            content: huge,
            settings: { model: 'nano', payload: huge },
        });
        const sig = computeNodesStructuralSignature([n]);
        expect(sig.length).toBeLessThan(2_000);
        expect(sig.includes(huge)).toBe(false);
        expect(compactStructuralString(huge)).toBe(`${huge.slice(0, 48)}#${huge.length}`);
    });
});
