import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../../types';
import { createGenerationNodeWriteController } from '../generationNodeWriteController';
import { createSunoGenerationObserver } from './sunoMusicObserver';

function fixture() {
    let current = true;
    let nodes: CanvasNode[] = [{ id: 'music', type: 'gen-music', x: 0, y: 0, width: 444, height: 250,
        nodeName: '原名称', prompt: '新标题', settings: { model: 'suno-v6', title: '原标题', isGenerating: true } }];
    let history: HistoryItem[] = [{ id: 'history', type: 'audio', url: '', prompt: '', time: '', status: 'generating', progress: 0, modelName: 'suno-v6' }];
    const queued: Array<() => void> = [];
    const writer = createGenerationNodeWriteController({ getNode: id => nodes.find(node => node.id === id),
        setNodes: action => { nodes = typeof action === 'function' ? action(nodes) : action; },
        interacting: () => false, schedule: (_key, run) => { queued.push(run); }, defer: run => run(), transition: run => run(),
        visual: () => {}, cancelDeferred: () => {}, orphaned: () => false, progressActive: () => false, progress: () => {} });
    writer.observeNodes(nodes);
    const writes = writer.bind(() => current, 'music'), publishSongs = vi.fn(), setHistoryProgress = vi.fn();
    const observer = createSunoGenerationObserver({ source: nodes[0], historyId: 'history', writes,
        readSourceSettings: () => nodes[0]?.settings,
        setHistory: action => { history = typeof action === 'function' ? action(history) : action; },
        setHistoryProgress, publishSongs });
    const finish = () => { while (queued.length) queued.shift()!(); };
    return { observer, publishSongs, setHistoryProgress, finish, nodes: () => nodes, history: () => history,
        invalidate: () => { current = false; }, deleteHistory: () => { history = []; },
        edit: () => { nodes = [{ ...nodes[0], settings: { ...nodes[0].settings, title: '任务中修改', keep: 123 } }]; } };
}
const stems = { kind: 'stems' as const, source: 'record' as const,
    vocals: { audio_url: 'https://audio.invalid/vocals.mp3', title: '人声' },
    instrumental: { video_url: 'https://audio.invalid/instrumental.mp3', title: '伴奏' } };
describe('Suno 应用层发布边界', () => {
    it('进度只查询当前节点配置，保留用户在生成期间修改的设置', () => {
        const f = fixture(); f.edit(); f.observer.progress(35); f.finish();
        expect(f.nodes()[0].settings).toMatchObject({ model: 'suno-v6', title: '任务中修改', keep: 123, generationProgress: 35 });
        expect(f.setHistoryProgress).toHaveBeenCalledWith('history', 35);
    });
    it('分离结果终态保留新配置和 feed/record 的原命名差异', () => {
        const record = fixture(); record.edit(); record.observer.completed(stems); record.finish();
        expect(record.nodes()[0]).toMatchObject({ nodeName: '新标题', isGenerating: false,
            settings: { keep: 123, title: '任务中修改', stemVocalsUrl: stems.vocals.audio_url, stemInstrumentalUrl: stems.instrumental.video_url } });
        const feed = fixture(); feed.observer.completed({ ...stems, source: 'feed' }); feed.finish();
        expect(feed.nodes()[0].nodeName).toBe('原名称'); expect(feed.history()[0].status).toBe('completed');
    });
    it.each(['完成', '失败'])('排队后切项目：旧%s不写新画布，原任务历史结算', kind => {
        const f = fixture(); const before = f.nodes()[0];
        if (kind === '完成') f.observer.completed(stems); else f.observer.failed('供应商失败');
        f.invalidate(); f.finish();
        expect(f.nodes()[0]).toBe(before); expect(f.history()[0].status).toBe(kind === '完成' ? 'completed' : 'failed');
    });
    it('完成与失败都不恢复用户已删除的历史', () => {
        const f = fixture(); f.deleteHistory(); f.observer.completed(stems); f.observer.failed('迟到错误'); f.finish();
        expect(f.history()).toEqual([]);
    });
    it('普通歌曲交给现有资源发布能力，不重新解释顺序或生成额外历史', () => {
        const f = fixture(); const songs = [{ id: 'b' }, { id: 'a' }];
        f.observer.completed({ kind: 'songs', songs });
        expect(f.publishSongs).toHaveBeenCalledExactlyOnceWith(songs);
        expect(f.history()).toHaveLength(1);
    });
});
