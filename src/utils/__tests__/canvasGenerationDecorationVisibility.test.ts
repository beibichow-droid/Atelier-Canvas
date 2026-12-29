import { afterEach, describe, expect, it, vi } from 'vitest';
const mode = vi.hoisted(() => ({ oss: true }));
vi.mock('../canvasStorageMode', () => ({ isCanvasOssDisplayMode: () => mode.oss }));
vi.mock('../mediaHostingOss', () => ({ MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT: 'oss-changed' }));
import { observeCanvasGenerationDecoration, getGenerationDecorationVideoResumeTime } from '../canvasGenerationDecorationVisibility';
describe('生成装饰可见性与播放接续', () => {
    afterEach(() => { vi.unstubAllGlobals(); mode.oss = true; });
    it('一个画布只创建一个观察器，旧目标注销后不接收晚到事件', () => {
        const instances: FakeObserver[] = [];
        class FakeObserver {
            observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn();
            constructor(public callback: IntersectionObserverCallback, public options: IntersectionObserverInit) { instances.push(this); }
        }
        vi.stubGlobal('IntersectionObserver', FakeObserver);
        const root = {}, stage = { parentElement: root };
        const a = { closest: () => stage, classList: { toggle: vi.fn(), remove: vi.fn() } } as unknown as HTMLElement, b = { closest: () => stage, classList: { toggle: vi.fn(), remove: vi.fn() } } as unknown as HTMLElement;
        const first = vi.fn(), second = vi.fn();
        const stopA = observeCanvasGenerationDecoration(a, first), stopB = observeCanvasGenerationDecoration(b, second);
        expect(instances).toHaveLength(1);
        expect(instances[0].options).toEqual({ root, rootMargin: '64px', threshold: 0 });
        const emit = (target: Element, isIntersecting: boolean) => instances[0].callback(
            [{ target, isIntersecting }] as IntersectionObserverEntry[], instances[0] as unknown as IntersectionObserver);
        emit(a, false); emit(b, true);
        expect(first).toHaveBeenLastCalledWith(false); expect(second).toHaveBeenLastCalledWith(true);
        stopA(); emit(a, true); expect(first).toHaveBeenCalledTimes(1);
        expect(instances[0].disconnect).not.toHaveBeenCalled();
        stopB(); expect(instances[0].disconnect).toHaveBeenCalledOnce();
    });
    it('画布外及缺少观察器时继续原显示', () => {
        const element = { closest: () => ({ parentElement: {} }) } as unknown as HTMLElement;
        vi.stubGlobal('IntersectionObserver', undefined);
        const fn = vi.fn(); observeCanvasGenerationDecoration(element, fn)(); expect(fn).toHaveBeenLastCalledWith(true);
        mode.oss = false; observeCanvasGenerationDecoration(element, fn)(); expect(fn).toHaveBeenLastCalledWith(true);
        observeCanvasGenerationDecoration({ closest: () => null } as unknown as HTMLElement, fn)();
        expect(fn).toHaveBeenLastCalledWith(true);
    });
    it('多个任务同时可见时保留默认动画，继续通知离屏状态', () => {
        mode.oss = false;
        let callback: IntersectionObserverCallback;
        vi.stubGlobal('IntersectionObserver', class {
            constructor(next: IntersectionObserverCallback) { callback = next; }
            observe() {} unobserve() {} disconnect() {}
        });
        const root = {}, visible = vi.fn();
        const elements = Array.from({ length: 12 }, () => ({ closest: () => ({ parentElement: root }),
            classList: { toggle: vi.fn(), remove: vi.fn() } }) as unknown as HTMLElement);
        const stops = elements.map(element => observeCanvasGenerationDecoration(element, visible));
        const emit = (count: number) => callback(elements.map((target, index) => ({ target, isIntersecting: index < count })) as IntersectionObserverEntry[], {} as IntersectionObserver);
        emit(5);
        expect(visible.mock.calls.filter(([shown]) => shown)).toHaveLength(5);
        visible.mockClear();
        emit(12);
        expect(visible).toHaveBeenCalledTimes(12);
        expect(visible.mock.calls.every(([shown]) => shown)).toBe(true);
        expect(elements.every(element => vi.mocked(element.classList.toggle).mock.calls.length === 0)).toBe(true);
        stops.forEach(stop => stop());
    });
    it('装饰视频按经过时间循环接续，不把旧素材位置应用到新素材', () => {
        const resume = { source: 'a.mp4', time: 8, pausedAt: 1000 };
        expect(getGenerationDecorationVideoResumeTime(resume, 'a.mp4', 10, 5000)).toBe(2);
        expect(getGenerationDecorationVideoResumeTime(resume, 'b.mp4', 10, 5000)).toBeNull();
        expect(getGenerationDecorationVideoResumeTime(resume, 'a.mp4', Infinity)).toBeNull();
        expect(getGenerationDecorationVideoResumeTime(resume, 'a.mp4', 0)).toBeNull();
    });
});
