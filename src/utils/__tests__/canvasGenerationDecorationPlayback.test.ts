import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ oss: true, pan: false, zoom: false, listeners: new Set<() => void>() }));
vi.mock('../canvasDragState', () => ({
    getCanvasPanning: () => state.pan,
    getCanvasZooming: () => state.zoom,
    subscribeCanvasPanActivity: (listener: () => void) => { state.listeners.add(listener); listener(); return () => state.listeners.delete(listener); },
    subscribeCanvasZoomActivity: (listener: () => void) => { state.listeners.add(listener); listener(); return () => state.listeners.delete(listener); },
}));
vi.mock('../canvasStorageMode', () => ({ isCanvasOssDisplayMode: () => state.oss }));
vi.mock('../mediaHostingOss', () => ({ MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT: 'oss-config' }));
import { registerGenerationDecorationVideo, setGenerationDecorationExternalFreeze } from '../canvasGenerationDecorationPlayback';

class Video extends EventTarget {
    paused = false;
    currentTime = 3;
    src = 'blob:原有地址';
    inCanvas = true;
    closest() { return this.inCanvas ? {} : null; }
    pause = vi.fn(() => { this.paused = true; });
    play = vi.fn(() => { this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); });
}

let stops: Array<() => void>;
function register(video = new Video()) {
    stops.push(registerGenerationDecorationVideo(video as unknown as HTMLVideoElement));
    return video;
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', new EventTarget());
    stops = [];
    state.oss = true;
    state.pan = false;
    state.zoom = false;
});
afterEach(() => {
    stops.forEach((stop) => stop());
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('空闲登记保持播放，不接管用户视频', () => {
    const a = register();
    const user = new Video();
    expect(a.paused).toBe(false);
    expect(a.pause).not.toHaveBeenCalled();
    expect(user.paused).toBe(false);
    expect(a.currentTime).toBe(3);
    expect(a.src).toBe('blob:原有地址');
});

it.each(['pan', 'zoom'] as const)('在 %s 期间暂停装饰视频并拦住晚到 autoplay，松手恢复', kind => {
    const video = register();
    state[kind] = true;
    state.listeners.forEach(listener => listener());
    expect(video.paused).toBe(true);
    video.paused = false;
    video.dispatchEvent(new Event('play'));
    expect(video.paused).toBe(true);
    state[kind] = false;
    state.listeners.forEach(listener => listener());
    expect(video.paused).toBe(false);
    expect(video.play).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(3);
});

it('平移交接缩放和外部冻结不会提前恢复', () => {
    const video = register();
    state.pan = true;
    state.listeners.forEach(listener => listener());
    state.zoom = true;
    state.pan = false;
    state.listeners.forEach(listener => listener());
    expect(video.play).not.toHaveBeenCalled();
    setGenerationDecorationExternalFreeze(video as unknown as HTMLVideoElement, true);
    state.zoom = false;
    state.listeners.forEach(listener => listener());
    expect(video.play).not.toHaveBeenCalled();
});

it('非 OSS 和画布外不冻结；切模式也不无故 pause', () => {
    const external = new Video();
    external.inCanvas = false;
    register(external);
    const video = register();
    expect(external.paused).toBe(false);
    expect(video.paused).toBe(false);
    state.oss = false;
    window.dispatchEvent(new Event('oss-config'));
    expect(video.pause).not.toHaveBeenCalled();
    expect(external.pause).not.toHaveBeenCalled();
});

it('全局冻结仍暂停，解除后才恢复', () => {
    const video = register();
    const target = video as unknown as HTMLVideoElement;
    setGenerationDecorationExternalFreeze(target, true);
    expect(video.paused).toBe(true);
    setGenerationDecorationExternalFreeze(target, false);
    vi.runOnlyPendingTimers();
    expect(video.play).toHaveBeenCalledOnce();
});

it('本地冻结跨模式切换仍受保护，纯本地冻结不被接管恢复', () => {
    state.oss = false;
    const video = register();
    const target = video as unknown as HTMLVideoElement;
    video.paused = true;
    setGenerationDecorationExternalFreeze(target, true);
    vi.runOnlyPendingTimers();
    setGenerationDecorationExternalFreeze(target, false);
    vi.runOnlyPendingTimers();
    expect(video.play).not.toHaveBeenCalled();
    setGenerationDecorationExternalFreeze(target, true);
    state.oss = true;
    window.dispatchEvent(new Event('oss-config'));
    expect(video.paused).toBe(true);
    state.oss = false;
    window.dispatchEvent(new Event('oss-config'));
    expect(video.play).not.toHaveBeenCalled();
    setGenerationDecorationExternalFreeze(target, false);
    vi.runOnlyPendingTimers();
    expect(video.play).toHaveBeenCalledOnce();
});
