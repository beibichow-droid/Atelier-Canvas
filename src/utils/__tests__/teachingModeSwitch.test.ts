import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ flush: vi.fn(), disk: vi.fn(), busy: vi.fn(), active: vi.fn() }));
vi.mock('../cacheDirectorySwitch', () => ({ flushCacheDirectoryState: mocks.flush }));
vi.mock('../cacheDirLocalStorage', () => ({ flushDiskLocalStorage: mocks.disk }));
vi.mock('../../app/studioShell/studioActivity', () => ({ studioActivitySnapshot: mocks.busy }));
vi.mock('../../stores/taskRuntimeStore', () => ({ taskRuntimeStore: { hasActiveGeneratingTasks: mocks.active } }));
import { registerTeachingModeSaver, switchTeachingMode } from '../teachingModeSwitch';
import { PENDING_TEACHING_MODE_KEY } from '../teachingMode';
import { setChatComposerInput } from '../chatComposerStore';
beforeEach(() => {
    vi.resetAllMocks();
    setChatComposerInput('');
    mocks.busy.mockReturnValue({ chat: new Set(), skill: new Set(), canvas: new Set() });
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    vi.stubGlobal('window', { location: { reload: vi.fn() } });
});
afterEach(() => vi.unstubAllGlobals());
it('waits for document, record and disk saves before committing a pending reload', async () => {
    let finish!: () => void;
    const remove = registerTeachingModeSaver(() => new Promise(resolve => { finish = resolve; }));
    const switching = switchTeachingMode();
    expect(localStorage.setItem).not.toHaveBeenCalled(); expect(window.location.reload).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish(); await switching; remove();
    expect(mocks.flush).toHaveBeenCalledOnce(); expect(mocks.disk).toHaveBeenCalledOnce();
    expect(localStorage.setItem).toHaveBeenCalledWith(PENDING_TEACHING_MODE_KEY, '1');
    expect(window.location.reload).toHaveBeenCalledOnce();
});
it('keeps unsent composer drafts in place instead of reloading', async () => {
    setChatComposerInput('还没有发送的内容');
    await expect(switchTeachingMode()).rejects.toThrow('草稿');
    expect(window.location.reload).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();
});
it('keeps the current mode and page when a task is active or saving fails', async () => {
    mocks.active.mockReturnValue(true);
    await expect(switchTeachingMode()).rejects.toThrow('完成');
    mocks.active.mockReturnValue(false); mocks.flush.mockRejectedValue(new Error('disk full'));
    await expect(switchTeachingMode()).rejects.toThrow('disk full');
    expect(localStorage.setItem).not.toHaveBeenCalled(); expect(window.location.reload).not.toHaveBeenCalled();
});
