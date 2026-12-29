import { afterEach, expect, it, vi } from 'vitest';
import { yieldBeforeGenCompletionUi } from '../yieldToMain';

afterEach(() => vi.unstubAllGlobals());

it('can publish a completed generation while a minimized window is not drawing frames', async () => {
    vi.stubGlobal('document', { hidden: true });
    vi.stubGlobal('requestAnimationFrame', () => { throw new Error('No animation frames while minimized'); });
    await expect(yieldBeforeGenCompletionUi()).resolves.toBeUndefined();
});
