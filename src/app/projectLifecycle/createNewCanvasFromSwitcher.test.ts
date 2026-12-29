import { expect, it, vi } from 'vitest';
import { createNewCanvasFromSwitcher } from './createNewCanvasFromSwitcher';

it('aborts downloads, refreshes the list, then clears through the existing document command', () => {
    const abortActiveDownloadUi = vi.fn();
    const refreshProjectList = vi.fn();
    const clearCanvas = vi.fn();
    createNewCanvasFromSwitcher({
        abortActiveDownloadUi,
        refreshProjectList,
        clearCanvas,
    });
    expect(abortActiveDownloadUi).toHaveBeenCalledOnce();
    expect(refreshProjectList).toHaveBeenCalledOnce();
    expect(clearCanvas).toHaveBeenCalledWith({ toastMessage: null });
    expect(clearCanvas.mock.invocationCallOrder[0]).toBeGreaterThan(
        refreshProjectList.mock.invocationCallOrder[0],
    );
    expect('generate' in createNewCanvasFromSwitcher).toBe(false);
});
