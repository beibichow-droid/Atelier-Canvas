import { expect, it, vi } from 'vitest';
import { toCanvasNodeRendererPickSession } from './toCanvasNodeRendererPickSession';

it('forwards pick finalize/dismiss and clipboard tip without leaking start/cancel internals', () => {
    const clipboardPromptReplaceTip = { nodeId: 'gen-1', nonce: 3 };
    const finalizeCompactRefCanvasPick = vi.fn();
    const finalizeStoryboardShotCanvasPick = vi.fn();
    const dismissStoryboardShotCanvasPick = vi.fn();
    const result = toCanvasNodeRendererPickSession({
        compactRefCanvasPickTargetNode: null,
        compactRefPickInputType: 'oref',
        clipboardPromptReplaceTip,
        finalizeCompactRefCanvasPick,
        finalizeStoryboardShotCanvasPick,
        dismissStoryboardShotCanvasPick,
    });

    expect(result.compactRefCanvasPickTargetNode).toBeNull();
    expect(result.compactRefPickInputType).toBe('oref');
    expect(result.clipboardPromptReplaceTip).toBe(clipboardPromptReplaceTip);
    expect(result.finalizeCompactRefCanvasPick).toBe(finalizeCompactRefCanvasPick);
    expect(result.finalizeStoryboardShotCanvasPick).toBe(finalizeStoryboardShotCanvasPick);
    expect(result.dismissStoryboardShotCanvasPick).toBe(dismissStoryboardShotCanvasPick);
    expect(Object.keys(result).sort()).toEqual([
        'clipboardPromptReplaceTip',
        'compactRefCanvasPickTargetNode',
        'compactRefPickInputType',
        'dismissStoryboardShotCanvasPick',
        'finalizeCompactRefCanvasPick',
        'finalizeStoryboardShotCanvasPick',
    ]);
    expect('startCompactRefCanvasPick' in result).toBe(false);
    expect('dismissCompactRefCanvasPick' in result).toBe(false);
    expect('setClipboardPromptReplaceTip' in result).toBe(false);
    expect('cancelReference' in result).toBe(false);
});
