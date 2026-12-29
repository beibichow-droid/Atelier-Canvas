import { expect, it, vi } from 'vitest';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import { shouldShowHistoryItemInStorageMode } from '../../../utils/globalOssMaterial';
import { createGenerationDocumentSession } from '../generationDocumentSession';
import { startExpandImageTask } from './expandImagePublication';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(yes => { resolve = yes; });
    return { promise, resolve };
}
function fixture() {
    const source = { id: 'source', type: 'input-image', content: '原图', x: 0, y: 0, width: 260, height: 280 } as CanvasNode;
    let nodes = [source], connections: Connection[] = [], history: HistoryItem[] = [], id = 0, queued = false;
    const writes: Array<() => void> = [];
    const documentSession = createGenerationDocumentSession();
    documentSession.replace('项目甲', false);
    const prepare = deferred<any>();
    const setter = <T>(read: () => T, write: (value: T) => void): Dispatch<SetStateAction<T>> => update => {
        const apply = () => write(typeof update === 'function' ? (update as (value: T) => T)(read()) : update);
        if (queued) writes.push(apply); else apply();
    };
    const settled = vi.fn();
    const start = () => startExpandImageTask({ documentSession, sourceNode: source, existingNodes: nodes,
        generateId: () => `id-${++id}`, modelId: 'model', modelName: '扩图模型',
        setNodes: setter(() => nodes, value => { nodes = value; }),
        setConnections: setter(() => connections, value => { connections = value; }),
        setHistory: setter(() => history, value => { history = value; }), onSettled: settled,
    }, { prepare: () => prepare.promise, now: () => 1000 });
    return { start, source, documentSession, prepare, settled,
        get nodes() { return nodes; }, get connections() { return connections; }, get history() { return history; },
        defer() { queued = true; }, flush() { while (writes.length) writes.shift()!(); },
        replaceNodes(value: CanvasNode[]) { nodes = value; }, deleteHistory() { history = []; },
    };
}
const prepared = { primaryDisplayUrl: 'https://test/缩略图.webp', primaryAssetId: 'asset', primaryThumbnailAssetId: 'thumb',
    previewActualSize: { width: 2000, height: 1000 }, displayUrls: ['https://test/缩略图.webp'], assetIds: ['asset'],
    thumbnailAssetIds: ['thumb'], originalUrls: ['https://test/原图.png'] };

it('固定本次结果节点和历史，关闭编辑 UI 不影响已派发任务完成', async () => {
    const f = fixture(), task = f.start()!;
    task.onRemoteTaskId?.('remote-1'); task.onProgress?.(100);
    expect(f.history[0]).toMatchObject({ status: 'generating', progress: 99, remoteTaskId: 'remote-1' });
    const result = task.onSuccess(['https://test/原图.png']);
    expect(f.nodes[1].content).toBe('https://test/原图.png');
    expect(f.history[0].status).toBe('generating');
    f.prepare.resolve(prepared); await result;
    expect(f.nodes[1]).toMatchObject({ id: task.previewNodeId, content: prepared.primaryDisplayUrl });
    expect(f.history[0]).toMatchObject({ id: task.historyId, remoteTaskId: 'remote-1', url: prepared.primaryDisplayUrl });
    expect(f.settled).toHaveBeenCalledOnce();
});

it('项目切换拒绝排队的画布初始化，已派发任务的历史与进度保留', () => {
    const f = fixture(); f.defer(); const task = f.start()!;
    task.onProgress?.(50); f.documentSession.replace('项目乙', false); f.flush();
    expect(f.nodes).toEqual([f.source]); expect(f.connections).toEqual([]);
    expect(f.history[0]).toMatchObject({ id: task.historyId, status: 'generating', progress: 50 });
});

it('异步素材增强完成后再次检查文档，不能写回同 ID 的新项目', async () => {
    const f = fixture(), task = f.start()!;
    const done = task.onSuccess(['https://test/原图.png']);
    f.documentSession.replace('项目乙', false);
    const other = { ...f.nodes[1], content: '乙项目素材' }; f.replaceNodes([other]);
    f.prepare.resolve(prepared); await done;
    expect(f.nodes).toEqual([other]); expect(f.settled).not.toHaveBeenCalled();
    expect(f.history[0]).toMatchObject({ id: task.historyId, status: 'completed', url: prepared.primaryDisplayUrl });
});

it('手动替换结果期间，素材增强不覆盖用户内容且不复活被删历史', async () => {
    const f = fixture(), task = f.start()!;
    const done = task.onSuccess(['https://test/原图.png']);
    const replacement = { ...f.nodes[1], content: '手动新图' };
    f.replaceNodes([f.source, replacement]); f.deleteHistory();
    f.prepare.resolve(prepared); await done;
    expect(f.nodes[1]).toEqual(replacement); expect(f.history).toEqual([]);
});

it('删除结果节点后不重新创建，重复完成或迟到失败不修改终态', async () => {
    const f = fixture(), task = f.start()!;
    f.replaceNodes([f.source]); const done = task.onSuccess(['https://test/原图.png']);
    f.prepare.resolve(prepared); await done;
    await task.onSuccess(['https://test/重复.png']); task.onError?.(new Error('迟到失败'));
    expect(f.nodes).toEqual([f.source]); expect(f.history[0].status).toBe('completed');
    expect(f.settled).toHaveBeenCalledOnce();
});

it('新项目的新尝试不被旧尝试进度和失败污染', () => {
    const f = fixture(), first = f.start()!;
    expect(f.start()).toBeNull();
    f.documentSession.replace('项目乙', false); const second = f.start()!;
    first.onProgress?.(80); first.onRemoteTaskId?.('旧任务'); first.onError?.(new Error('旧失败'));
    expect(f.history.find(item => item.id === second.historyId)).toMatchObject({ status: 'generating', progress: 0 });
    expect(f.history.find(item => item.id === second.historyId)?.remoteTaskId).toBeUndefined();
    second.onError?.(new Error('本次失败'));
    expect(f.history[0]).toMatchObject({ status: 'failed', errorMsg: '本次失败' });
});

it('素材增强失败仍保留已付费取得的远程结果', async () => {
    const f = fixture(), task = f.start()!;
    const done = task.onSuccess(['https://test/原图.png']);
    f.prepare.resolve({ ...prepared, primaryDisplayUrl: null }); await done;
    expect(f.nodes[1].content).toBe('https://test/原图.png'); expect(f.history[0].status).toBe('completed');
    expect(shouldShowHistoryItemInStorageMode(f.history[0], true)).toBe(true);
    expect(shouldShowHistoryItemInStorageMode(f.history[0], false)).toBe(true);
});

it('扩图完成后在 OSS / 本地历史都能看见', async () => {
    const f = fixture(), task = f.start()!;
    const done = task.onSuccess(['https://test/原图.png']);
    f.prepare.resolve(prepared); await done;
    expect(shouldShowHistoryItemInStorageMode(f.history[0], true)).toBe(true);
    expect(shouldShowHistoryItemInStorageMode(f.history[0], false)).toBe(true);
});

it('已提交任务切项目后成功与远程任务号仍更新原历史，新项目同节点可立即提交', async () => {
    const f = fixture(), first = f.start()!;
    f.documentSession.replace('项目乙', false); const second = f.start()!;
    first.onRemoteTaskId?.('旧项目远程任务'); first.onProgress?.(42);
    const done = first.onSuccess(['https://test/原图.png']);
    f.prepare.resolve(prepared); await done;
    expect(f.history.find(item => item.id === first.historyId)).toMatchObject({ status: 'completed', remoteTaskId: '旧项目远程任务' });
    expect(f.history.find(item => item.id === second.historyId)?.status).toBe('generating');
    expect(f.nodes.find(node => node.id === second.previewNodeId)?.content).toBe('');
    expect(f.start()).toBeNull();
    second.onError?.(new Error('释放本次')); expect(f.start()).not.toBeNull();
});

it('切项目后的失败只结束原历史，旧释放不会清掉新尝试', () => {
    const f = fixture(), first = f.start()!;
    f.documentSession.replace('项目乙', false); const second = f.start()!;
    first.onError?.(new Error('远端失败'));
    expect(f.history.find(item => item.id === first.historyId)).toMatchObject({ status: 'failed', errorMsg: '远端失败' });
    expect(f.history.find(item => item.id === second.historyId)?.status).toBe('generating');
    expect(f.start()).toBeNull(); expect(f.settled).not.toHaveBeenCalled();
});
