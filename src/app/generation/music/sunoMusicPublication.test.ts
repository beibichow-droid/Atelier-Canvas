import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../../types';
import { createGenerationNodeWriteController } from '../generationNodeWriteController';
import { finalizeSunoMusicSuccess } from './sunoMusicPublication';
import { persistSunoAudioToLocal, resolveSunoMusicPlaybackUrl } from '../../../services/generation/audioResultStorage';
import { probeAudioDurationSeconds } from '../../../utils/inputImageAudioStrip';
import { isGlobalOssUploadEnabled } from '../../../utils/mediaHostingOss';

vi.mock('../../../services/generation/audioResultStorage', () => ({
    persistSunoAudioToLocal: vi.fn(), resolveSunoMusicPlaybackUrl: vi.fn(), SUNO_STREAM_REDOWNLOAD_MS: 12000,
}));
vi.mock('../../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: vi.fn() }));
vi.mock('../../../utils/assetDownloader', () => ({ ensureHistoryItemAssetsDownloaded: vi.fn(async () => {}) }));
vi.mock('../../../utils/inputImageAudioStrip', async importOriginal => ({
    ...await importOriginal<typeof import('../../../utils/inputImageAudioStrip')>(), probeAudioDurationSeconds: vi.fn(),
}));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
const originalUrl = 'https://audio.invalid/main.mp3', ossUrl = 'https://oss.invalid/main.mp3';
const uploaded = { playbackUrl: ossUrl, usedOss: true, ossSettings: { _ossRemoteUrl: ossUrl } };
beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(true);
    vi.mocked(persistSunoAudioToLocal).mockResolvedValue();
    vi.mocked(probeAudioDurationSeconds).mockResolvedValue(undefined);
    vi.mocked(resolveSunoMusicPlaybackUrl).mockResolvedValue({ playbackUrl: originalUrl, usedOss: false, ossSettings: {} });
});
function fixture() {
    let current = true;
    let nodes: CanvasNode[] = [{ id: 'music', type: 'gen-music', x: 0, y: 0, width: 444, height: 250,
        content: '', settings: { model: 'suno-v6', title: '原标题', isGenerating: true } }];
    let history: HistoryItem[] = [{ id: 'history', type: 'audio', url: '', prompt: '', time: '', status: 'generating',
        progress: 0, modelName: 'suno-v6', startTime: 100 }];
    const queue: Array<() => void> = [], updaters: Array<() => void> = [];
    let deferReact = false;
    const writer = createGenerationNodeWriteController({ getNode: id => nodes.find(node => node.id === id),
        setNodes: action => { const apply = () => { nodes = typeof action === 'function' ? action(nodes) : action; };
            if (deferReact) updaters.push(apply); else apply(); },
        interacting: () => false, schedule: (_key, run) => { queue.push(run); }, defer: run => run(), transition: run => run(),
        visual: () => {}, cancelDeferred: () => {}, orphaned: () => false, progressActive: () => false, progress: () => {} });
    writer.observeNodes(nodes);
    const source = nodes[0], item = history[0], writes = writer.bind(() => current, source.id);
    return {
        publish: () => finalizeSunoMusicSuccess({ songs: [{ id: 'main', batch_index: 0, audio_url: originalUrl, title: '生成歌曲' },
            { id: 'alt', batch_index: 1, audio_url: 'https://audio.invalid/alt.mp3' }], historyItem: item,
            setHistory: action => { history = typeof action === 'function' ? action(history) : action; },
            writes, getNode: id => nodes.find(node => node.id === id), node: source,
            historyPrompt: '提示词', title: '原标题', model: 'suno-v6', makeInstrumental: false, lyrics: '' }),
        flush: () => { while (queue.length) queue.shift()!(); },
        flushReact: () => { while (updaters.length) updaters.shift()!(); },
        deferReact: () => { deferReact = true; },
        nodes: () => nodes, history: () => history,
        edit: (patch: Partial<CanvasNode>) => { nodes = [{ ...nodes[0], ...patch, settings: { ...nodes[0].settings, ...patch.settings } }]; },
        deleteHistory: () => { history = []; },
        addSameClipHistory: () => { history.push({ ...item, id: 'other', clipId: 'main', duration: 77 }); },
        invalidate: () => { current = false; },
        recreate: () => { writer.observeNodes([]); nodes = [{ ...source }]; writer.observeNodes(nodes); },
    };
}
const reachUpload = () => vi.waitFor(() => expect(resolveSunoMusicPlaybackUrl).toHaveBeenCalledTimes(1));

describe('音乐资源发布归属与缓存失败', () => {
    it('用户已删除历史，完成回调不得重新创建', async () => {
        const f = fixture(); f.deleteHistory(); f.publish(); await reachUpload(); f.flush();
        expect(f.history()).toEqual([]); expect(f.nodes()[0].content).toBe(originalUrl);
    });
    it('手动替换音频后，迟到 OSS 不覆盖节点，但原历史仍可完成', async () => {
        const upload = deferred<typeof uploaded>(); vi.mocked(resolveSunoMusicPlaybackUrl).mockReturnValue(upload.promise);
        const f = fixture(); f.publish(); f.flush(); await reachUpload();
        f.edit({ content: 'manual', settings: { audioUrl: 'manual', title: '手动标题' } });
        upload.resolve(uploaded); await vi.waitFor(() => expect(f.history()[0].url).toBe(ossUrl)); f.flush();
        expect(f.nodes()[0]).toMatchObject({ content: 'manual', settings: { audioUrl: 'manual', title: '手动标题' } });
    });
    it('时长探测只完善固定历史，不修改相同 clip 的其他记录', async () => {
        const duration = deferred<number>(); vi.mocked(probeAudioDurationSeconds).mockReturnValueOnce(duration.promise);
        const f = fixture(); f.addSameClipHistory(); f.publish(); f.flush(); await reachUpload();
        duration.resolve(30); await vi.waitFor(() => expect(f.history()[0].duration).toBe(30));
        expect(f.history()[1].duration).toBe(77);
    });
    it.each(['排队', 'React 求值'])('%s之前手动替换，已就绪 OSS 补写仍被拒绝', async stage => {
        vi.mocked(resolveSunoMusicPlaybackUrl).mockResolvedValue(uploaded);
        const f = fixture(); f.publish(); f.flush(); await reachUpload();
        if (stage === 'React 求值') { f.deferReact(); f.flush(); }
        f.edit({ content: 'manual', settings: { audioUrl: 'manual' } });
        f.flush(); f.flushReact();
        expect(f.nodes()[0].content).toBe('manual'); expect(f.history()[0].url).toBe(ossUrl);
    });
    it('快速 OSS 和时长结果可与尚未提交的主结果合并，不丢歌词、主曲或时长', async () => {
        vi.mocked(resolveSunoMusicPlaybackUrl).mockResolvedValue(uploaded);
        vi.mocked(probeAudioDurationSeconds).mockResolvedValue(31);
        const f = fixture(); f.publish(); await reachUpload();
        await vi.waitFor(() => expect(f.history()[0].duration).toBe(31)); f.flush();
        expect(f.nodes()[0]).toMatchObject({ content: ossUrl, isGenerating: false, width: 444, height: 250,
            settings: { model: 'suno-v6', clipId: 'main', alternateClipIds: ['alt'], duration: '31', audioUrl: ossUrl } });
        expect(f.history()).toHaveLength(1); expect(f.history()[0].startTime).toBe(100);
    });
    it('异步补写保留用户新标题、自定义尺寸和无关设置', async () => {
        const upload = deferred<typeof uploaded>(); vi.mocked(resolveSunoMusicPlaybackUrl).mockReturnValue(upload.promise);
        const f = fixture(); f.publish(); f.flush(); await reachUpload();
        f.edit({ width: 700, height: 222, settings: { title: '新标题', musicTitle: '自定名称', keep: 42 } });
        upload.resolve(uploaded); await vi.waitFor(() => expect(f.history()[0].url).toBe(ossUrl)); f.flush();
        expect(f.nodes()[0]).toMatchObject({ width: 700, height: 222, settings: { title: '新标题', musicTitle: '自定名称', keep: 42 } });
    });
    it('时长探测排队后替换音频，不把旧时长写给新素材', async () => {
        const duration = deferred<number>(); vi.mocked(probeAudioDurationSeconds).mockReturnValueOnce(duration.promise);
        const f = fixture(); f.publish(); f.flush(); await reachUpload();
        duration.resolve(30); await vi.waitFor(() => expect(f.history()[0].duration).toBe(30));
        f.edit({ content: 'manual', settings: { audioUrl: 'manual', duration: '99' } }); f.flush();
        expect(f.nodes()[0].settings?.duration).toBe('99');
    });
    it.each(['失效', '删除重建'])('源%s后仅完善原历史，旧 OSS 和时长不写新节点', async kind => {
        const upload = deferred<typeof uploaded>(); vi.mocked(resolveSunoMusicPlaybackUrl).mockReturnValue(upload.promise);
        vi.mocked(probeAudioDurationSeconds).mockResolvedValue(32);
        const f = fixture(); f.publish(); f.flush(); await reachUpload();
        if (kind === '失效') f.invalidate(); else f.recreate();
        const before = f.nodes()[0]; upload.resolve(uploaded);
        await vi.waitFor(() => expect(f.history()[0].url).toBe(ossUrl)); f.flush();
        expect(f.nodes()[0]).toBe(before);
    });
    it('等待 OSS 期间删除历史，迟到完成不复活它', async () => {
        const upload = deferred<typeof uploaded>(); vi.mocked(resolveSunoMusicPlaybackUrl).mockReturnValue(upload.promise);
        const f = fixture(); f.publish(); f.flush(); await reachUpload(); f.deleteHistory();
        upload.resolve(uploaded); await vi.waitFor(() => expect(probeAudioDurationSeconds).toHaveBeenCalledTimes(2));
        f.flush(); expect(f.history()).toEqual([]); expect(f.nodes()[0].content).toBe(ossUrl);
    });
    it('本地缓存拒绝和时长探测失败不影响已完成歌曲', async () => {
        vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(false);
        vi.mocked(persistSunoAudioToLocal).mockRejectedValue(new Error('磁盘不可写'));
        vi.mocked(probeAudioDurationSeconds).mockRejectedValue(new Error('无法读取时长'));
        const f = fixture(); f.publish(); f.flush();
        await vi.waitFor(() => expect(persistSunoAudioToLocal).toHaveBeenCalledTimes(1));
        expect(f.history()[0]).toMatchObject({ status: 'completed', url: originalUrl });
        expect(f.nodes()[0]).toMatchObject({ isGenerating: false, content: originalUrl });
        expect(resolveSunoMusicPlaybackUrl).not.toHaveBeenCalled();
    });
    it('OSS 上传异常不回退生成终态，也不清掉可播放原地址', async () => {
        vi.mocked(resolveSunoMusicPlaybackUrl).mockRejectedValue(new Error('上传失败'));
        const f = fixture(); f.publish(); f.flush(); await reachUpload();
        expect(f.history()[0]).toMatchObject({ status: 'completed', url: originalUrl });
        expect(f.nodes()[0].content).toBe(originalUrl);
    });
});
