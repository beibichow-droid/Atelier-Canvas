import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMotionVideoPreparation } from './useMotionVideoPreparation';
import { createMotionDraft } from './studioMotionControl';

const mocks = vi.hoisted(() => ({ global: false, validate: vi.fn(), poster: vi.fn(), upload: vi.fn(), updates: [] as Array<{ phase: string; duration?: number }>, cleanups: [] as Array<() => void> }));
vi.mock('react', () => ({
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, vi.fn(value => mocks.updates.push(value))],
    useEffect: (effect: () => void | (() => void)) => { const cleanup = effect(); if (cleanup) mocks.cleanups.push(cleanup); },
}));
vi.mock('../../utils/klingMotionVideoValidation', () => ({ validateKlingMotionVideo: mocks.validate }));
vi.mock('../../utils/image', () => ({ captureVideoPosterDataUrl: mocks.poster }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ uploadKlingPanelFileToMediaHosting: mocks.upload }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: () => mocks.global, MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT: 'hosting-change' }));

function mount() {
    vi.stubGlobal('window', new EventTarget());
    mocks.poster.mockResolvedValue('data:image/png;base64,poster');
    const draft = { ...createMotionDraft(), videoFile: new File(['video'], 'action.mp4', { type: 'video/mp4' }) };
    let latest = draft;
    const setDraft = vi.fn(update => { latest = typeof update === 'function' ? update(latest) : update; });
    useMotionVideoPreparation(draft, setDraft);
    return { draft, setDraft, latest: () => latest };
}
afterEach(() => { mocks.cleanups.splice(0).forEach(cleanup => cleanup()); mocks.global = false; mocks.updates = []; vi.resetAllMocks(); vi.unstubAllGlobals(); });

describe('motion video automatic preparation', () => {
    it('waits for a chosen clip instead of uploading a long video', async () => {
        mocks.global = true; mocks.validate.mockResolvedValue(25);
        mount();
        await vi.waitFor(() => expect(mocks.updates).toContainEqual(expect.objectContaining({ phase: 'trimming', duration: 25 })));
        expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.poster).not.toHaveBeenCalled();
    });
    it('validates and uploads automatically in global OSS mode without a confirmation panel', async () => {
        mocks.global = true; mocks.validate.mockResolvedValue(undefined); mocks.upload.mockResolvedValue('https://oss.invalid/action.mp4');
        const result = mount();
        await vi.waitFor(() => expect(result.latest().videoUrl).toBe('https://oss.invalid/action.mp4'));
        expect(mocks.upload).toHaveBeenCalledExactlyOnceWith(result.draft.videoFile, 'video');
        expect(mocks.validate.mock.invocationCallOrder[0]).toBeLessThan(mocks.upload.mock.invocationCallOrder[0]);
    });
    it('keeps a validated local video local when hosting is disabled', async () => {
        mocks.validate.mockResolvedValue(undefined);
        const result = mount();
        await vi.waitFor(() => expect(result.latest().videoPoster).toBeTruthy());
        expect(mocks.upload).not.toHaveBeenCalled();
        expect(result.latest().videoUrl).toBe('');
    });
    it('does not upload a video rejected by the existing limits', async () => {
        mocks.global = true; mocks.validate.mockRejectedValue(new Error('视频时长不能少于 3秒'));
        const result = mount();
        await vi.waitFor(() => expect(mocks.validate).toHaveBeenCalledOnce());
        expect(mocks.upload).not.toHaveBeenCalled(); expect(result.setDraft).not.toHaveBeenCalled();
    });
    it('ignores a replaced or removed video when its upload finishes late', async () => {
        mocks.global = true; mocks.validate.mockResolvedValue(undefined);
        let finish!: (url: string) => void;
        mocks.upload.mockReturnValue(new Promise<string>(resolve => { finish = resolve; }));
        const result = mount();
        await vi.waitFor(() => expect(mocks.upload).toHaveBeenCalledOnce());
        mocks.cleanups.splice(0).forEach(cleanup => cleanup());
        finish('https://oss.invalid/old.mp4');
        await Promise.resolve(); await Promise.resolve();
        expect(result.latest().videoUrl).toBe('');
    });
});
