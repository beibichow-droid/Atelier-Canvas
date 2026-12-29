import { expect, it, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generationDocumentSession';
import { submitExpandImage } from './expandImageSubmission';

it('先持有请求独立图片再关闭 UI，并在任务完成后释放', async () => {
    const events: string[] = [];
    const success = vi.fn();
    await submitExpandImage({ imageUrl: 'blob:编辑器', onStart: () => { events.push('开始'); return { onSuccess: success }; },
        onClose: () => { events.push('关闭'); }, run: async url => { events.push(url); return ['结果']; },
    }, { clone: async () => { events.push('克隆'); return 'blob:请求'; }, release: url => events.push(`释放${url}`) });
    expect(events).toEqual(['克隆', '开始', '关闭', 'blob:请求', '释放blob:请求']);
    expect(success).toHaveBeenCalledWith(['结果']);
});

it('素材克隆时切项目，拒绝创建占位节点和发送付费请求', async () => {
    const documentSession = createGenerationDocumentSession(); documentSession.replace('甲', false);
    const start = vi.fn(), run = vi.fn(), close = vi.fn(), release = vi.fn();
    await submitExpandImage({ documentSession, imageUrl: 'blob:旧素材', onStart: start, onClose: close, run }, {
        clone: async () => { documentSession.replace('乙', false); return 'blob:快照'; }, release,
    });
    expect(start).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith('blob:快照');
});

it('回调绑定本次返回对象，不读取后来任务的引用', async () => {
    const first = { onSuccess: vi.fn(), onProgress: vi.fn() }, second = { onSuccess: vi.fn() };
    let active = first;
    await submitExpandImage({ imageUrl: 'https://test/原图', onStart: () => active, onClose: () => {},
        run: async (_url, callbacks) => { active = second as typeof first; callbacks.onProgress?.(25); return ['结果']; },
    });
    expect(first.onSuccess).toHaveBeenCalledWith(['结果']); expect(first.onProgress).toHaveBeenCalledWith(25);
    expect(second.onSuccess).not.toHaveBeenCalled();
});

it('付费派发后切项目仍把远端进度、任务号和结果交给原任务归属回调', async () => {
    const documentSession = createGenerationDocumentSession(); documentSession.replace('甲', false);
    const callbacks = { onSuccess: vi.fn(), onRemoteTaskId: vi.fn(), onProgress: vi.fn(), onError: vi.fn() };
    await submitExpandImage({ documentSession, imageUrl: 'https://test/原图', onStart: () => callbacks, onClose: () => {},
        run: async (_url, bound) => { documentSession.replace('乙', false); bound.onRemoteTaskId?.('旧远程任务'); bound.onProgress?.(30); return ['结果']; },
    });
    expect(callbacks.onRemoteTaskId).toHaveBeenCalledWith('旧远程任务'); expect(callbacks.onProgress).toHaveBeenCalledWith(30);
    expect(callbacks.onSuccess).toHaveBeenCalledWith(['结果']);
});

it('付费派发后切项目并失败，原任务失败回调仍执行释放逻辑', async () => {
    const documentSession = createGenerationDocumentSession(); documentSession.replace('甲', false);
    const failed = vi.fn();
    await submitExpandImage({ documentSession, imageUrl: 'https://test/原图', onStart: () => ({ onSuccess: vi.fn(), onError: failed }), onClose: () => {},
        run: async () => { documentSession.replace('乙', false); throw new Error('旧远端失败'); },
    });
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: '旧远端失败' }));
});
