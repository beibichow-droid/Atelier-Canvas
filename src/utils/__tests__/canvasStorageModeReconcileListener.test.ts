import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ oss: false }));
vi.mock('../mediaHostingOss', async importOriginal => ({
    ...await importOriginal<typeof import('../mediaHostingOss')>(),
    isGlobalOssUploadEnabled: () => state.oss,
}));
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../mediaHostingOss';
import { attachCanvasStorageModeReconcileListener } from '../canvasStorageModeReconcile';
import { beginStorageTransaction, endStorageTransaction, isStorageTransactionActive } from '../cacheStorageGuard';

let unsubscribe: (() => void) | undefined;
beforeEach(() => { vi.stubGlobal('window', new EventTarget()); state.oss = false; });
afterEach(() => { unsubscribe?.(); endStorageTransaction(); vi.unstubAllGlobals(); });
describe('independent storage migration scheduling', () => {
    it('waits for the canvas storage transaction then reconciles the independent document', async () => {
        const getNodes = vi.fn(() => []), error = vi.fn();
        unsubscribe = attachCanvasStorageModeReconcileListener({ deferIfBusy: true, getNodes, setNodes: vi.fn(), toast: { error } });
        beginStorageTransaction('canvas-test'); state.oss = true;
        window.dispatchEvent(new Event(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT));
        expect(getNodes).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled();
        endStorageTransaction();
        await vi.waitFor(() => expect(isStorageTransactionActive()).toBe(false));
        expect(getNodes).toHaveBeenCalledOnce();
        unsubscribe(); state.oss = false;
        window.dispatchEvent(new Event(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT));
        expect(getNodes).toHaveBeenCalledOnce();
    });
    it('retains the existing canvas warning when deferred mode is not enabled', () => {
        const error = vi.fn(), getNodes = vi.fn(() => []);
        unsubscribe = attachCanvasStorageModeReconcileListener({ getNodes, setNodes: vi.fn(), toast: { error } });
        beginStorageTransaction('canvas-test'); state.oss = true;
        window.dispatchEvent(new Event(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT));
        expect(getNodes).not.toHaveBeenCalled(); expect(error).toHaveBeenCalledOnce();
    });
});
