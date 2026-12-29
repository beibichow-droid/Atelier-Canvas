import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const frameBudget = vi.hoisted(() => ({ pressure: 'idle' }));
vi.mock('../globalOssMaterial', () => ({ isGlobalOssUploadEnabled: () => true, collectOssThumbUrlsFromNode: () => [] }));
vi.mock('../canvasDragState', () => ({ isCanvasGenerationBurst: () => false }));
vi.mock('../ossThumbLodUrl', () => ({ mapUrlsToOssThumbLod: (urls: string[]) => urls }));
vi.mock('../frameBudgetScheduler', () => ({ getFrameBudgetPressure: () => frameBudget.pressure }));
import { replaceOssThumbPreloadCandidates, resetOssThumbPreloadState, setOssThumbPreloadPaused,
    scheduleOssThumbPreloadAfterInteraction, OSS_THUMB_RING_SETTLE_MS, getOssThumbViewportAudit,
    isOssThumbPreloaded, flushOssThumbPreloadNow, enqueueOssThumbPreload } from '../ossThumbViewport';

describe('视口预加载候选替换', () => {
    const images: FakeImage[] = [];
    class FakeImage {
        decoding = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null;
        url = '';
        set src(value: string) { this.url = value; images.push(this); }
        removeAttribute() { this.url = ''; }
    }
    const urls = (...ids: string[]) => ids.map(id => `https://bucket/thumbnails/${id}.webp`);
    beforeEach(() => { frameBudget.pressure = 'idle'; vi.useFakeTimers(); resetOssThumbPreloadState(); images.length = 0; vi.stubGlobal('Image', FakeImage); });
    afterEach(() => { resetOssThumbPreloadState(); vi.useRealTimers(); vi.unstubAllGlobals(); });
    it('连续切换区域只加载最新待办，保留可见区与环带时序', () => {
        setOssThumbPreloadPaused(true);
        for (const id of ['a', 'b', 'c']) replaceOssThumbPreloadCandidates({ visible: urls(id), preload: urls(`${id}-ring`) });
        expect(images).toHaveLength(0);
        scheduleOssThumbPreloadAfterInteraction();
        expect(images.map(image => image.url)).toEqual(urls('c'));
        vi.advanceTimersByTime(OSS_THUMB_RING_SETTLE_MS - 1);
        expect(images).toHaveLength(1);
        vi.advanceTimersByTime(1); vi.runOnlyPendingTimers();
        expect(images.map(image => image.url)).toEqual(urls('c', 'c-ring'));
    });
    it('取消远区在途请求，释放的名额只服务新候选且并发不超过三', () => {
        replaceOssThumbPreloadCandidates({ visible: urls('a', 'b', 'c', 'd'), preload: [] });
        expect(images).toHaveLength(3);
        const oldPending = urls('a', 'b', 'c', 'd').filter(url => !images.some(image => image.url === url));
        const late = images[0].onload!;
        replaceOssThumbPreloadCandidates({ visible: urls('e', 'f'), preload: [] });
        late(); vi.runOnlyPendingTimers();
        expect(images).toHaveLength(5);
        expect(images.slice(0, 3).every(image => image.url === '' && image.onload === null)).toBe(true);
        expect(images.some(image => oldPending.includes(image.url))).toBe(false);
        expect(getOssThumbViewportAudit().inflightUrls).toBe(2);
        expect(getOssThumbViewportAudit().loadedUrls).toBe(0);
    });
    it.each([
        ['松手恢复', scheduleOssThumbPreloadAfterInteraction],
        ['取消暂停', () => setOssThumbPreloadPaused(false)],
        ['立即刷新', flushOssThumbPreloadNow],
    ] as const)('%s 时释放远区慢请求，无需再次替换候选', (_label, resume) => {
        replaceOssThumbPreloadCandidates({ visible: urls('a', 'b', 'c'), preload: [] });
        const late = images[0].onload!;
        setOssThumbPreloadPaused(true);
        replaceOssThumbPreloadCandidates({ visible: urls('new'), preload: urls('ring') });
        expect(getOssThumbViewportAudit().inflightUrls).toBe(3);
        expect(images.every(image => image.url !== '')).toBe(true);
        resume(); vi.advanceTimersByTime(0);
        expect(images.some(image => image.url === urls('new')[0])).toBe(true);
        expect(images.slice(0, 3).every(image => image.url === '')).toBe(true);
        const before = getOssThumbViewportAudit();
        late();
        expect(getOssThumbViewportAudit()).toEqual(before);
        expect(before.inflightUrls).toBeLessThanOrEqual(3);
        if (_label === '松手恢复') {
            expect(images).toHaveLength(4);
            vi.advanceTimersByTime(OSS_THUMB_RING_SETTLE_MS); vi.runOnlyPendingTimers();
            expect(images.at(-1)?.url).toBe(urls('ring')[0]);
        }
    });
    it('失败不写入成功缓存，下次候选更新允许重试且不自动无限重试', () => {
        replaceOssThumbPreloadCandidates({ visible: urls('failed'), preload: [] });
        const failed = images[0].onerror!;
        failed(); failed(); vi.runOnlyPendingTimers();
        expect(isOssThumbPreloaded(urls('failed')[0])).toBe(false);
        expect(getOssThumbViewportAudit().inflightUrls).toBe(0);
        expect(images).toHaveLength(1);
        replaceOssThumbPreloadCandidates({ visible: urls('failed'), preload: [] });
        expect(images).toHaveLength(2);
        images[1].onload?.();
        expect(isOssThumbPreloaded(urls('failed')[0])).toBe(true);
        replaceOssThumbPreloadCandidates({ visible: urls('failed'), preload: [] });
        expect(images).toHaveLength(2);
    });
    it('暂停期间保留最新候选内的在途请求和追加候选', () => {
        replaceOssThumbPreloadCandidates({ visible: urls('keep', 'old'), preload: [] });
        const kept = images.find(image => image.url === urls('keep')[0])!;
        setOssThumbPreloadPaused(true);
        replaceOssThumbPreloadCandidates({ visible: urls('keep'), preload: [] });
        enqueueOssThumbPreload(urls('old'), { priority: 'visible' });
        scheduleOssThumbPreloadAfterInteraction();
        expect(images).toHaveLength(2);
        expect(images.every(image => image.url !== '')).toBe(true);
        kept.onload?.();
        expect(isOssThumbPreloaded(urls('keep')[0])).toBe(true);
        expect(getOssThumbViewportAudit().inflightUrls).toBe(1);
    });
    it('同一节点回填新图可以替换地址，空候选清除已删除节点待办', () => {
        setOssThumbPreloadPaused(true);
        replaceOssThumbPreloadCandidates({ visible: urls('old'), preload: [] });
        replaceOssThumbPreloadCandidates({ visible: urls('new'), preload: [] });
        scheduleOssThumbPreloadAfterInteraction();
        expect(images.map(image => image.url)).toEqual(urls('new'));
        setOssThumbPreloadPaused(true);
        replaceOssThumbPreloadCandidates({ visible: urls('deleted'), preload: [] });
        replaceOssThumbPreloadCandidates({ visible: [], preload: [] });
        scheduleOssThumbPreloadAfterInteraction();
        expect(images).toHaveLength(1);
        expect(getOssThumbViewportAudit().inflightUrls).toBe(0);
    });
    it('已取消地址重新进入视口时，旧回调不能移除新请求', () => {
        replaceOssThumbPreloadCandidates({ visible: urls('same'), preload: [] });
        const late = images[0].onload!;
        replaceOssThumbPreloadCandidates({ visible: [], preload: [] });
        replaceOssThumbPreloadCandidates({ visible: urls('same'), preload: [] });
        late();
        expect(getOssThumbViewportAudit().inflightUrls).toBe(1);
        expect(isOssThumbPreloaded(urls('same')[0])).toBe(false);
        images[1].onload?.();
        expect(getOssThumbViewportAudit().inflightUrls).toBe(0);
        expect(isOssThumbPreloaded(urls('same')[0])).toBe(true);
    });
    it('项目重置清除暂停期间的候选，恢复时不取消新项目请求', () => {
        setOssThumbPreloadPaused(true);
        replaceOssThumbPreloadCandidates({ visible: urls('old-project'), preload: [] });
        resetOssThumbPreloadState();
        enqueueOssThumbPreload(urls('new-project'), { priority: 'visible' });
        setOssThumbPreloadPaused(true);
        scheduleOssThumbPreloadAfterInteraction();
        expect(images.map(image => image.url)).toEqual(urls('new-project'));
        expect(getOssThumbViewportAudit().inflightUrls).toBe(1);
    });
    it('环带同时只解码一条，下一条等空闲回调', () => {
        replaceOssThumbPreloadCandidates({ visible: [], preload: urls('p1', 'p2', 'p3') });
        vi.runOnlyPendingTimers();
        expect(images).toHaveLength(1);
        expect(images[0].url).toBe(urls('p1')[0]);
        images[0].onload?.();
        vi.runOnlyPendingTimers();
        expect(images).toHaveLength(2);
        expect(images[1].url).toBe(urls('p2')[0]);
    });
    it('帧预算 critical 时不新开环带，恢复后再加载', () => {
        frameBudget.pressure = 'critical';
        replaceOssThumbPreloadCandidates({ visible: urls('now'), preload: urls('later') });
        expect(images.map(image => image.url)).toEqual(urls('now'));
        frameBudget.pressure = 'idle';
        vi.runOnlyPendingTimers();
        expect(images.map(image => image.url)).toEqual(urls('now', 'later'));
    });
    it('项目重置后旧回调和重复完成回调不能污染新队列', () => {
        replaceOssThumbPreloadCandidates({ visible: urls('old'), preload: [] });
        const late = images[0].onload!;
        resetOssThumbPreloadState();
        replaceOssThumbPreloadCandidates({ visible: urls('new'), preload: [] });
        const before = getOssThumbViewportAudit();
        late(); late();
        expect(getOssThumbViewportAudit()).toEqual(before);
        const done = images[1].onload!; done(); done();
        expect(getOssThumbViewportAudit().inflightUrls).toBe(0);
        expect(getOssThumbViewportAudit().loadedUrls).toBe(1);
    });
});
