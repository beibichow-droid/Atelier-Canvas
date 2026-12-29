import { afterEach, expect, it } from 'vitest';
import { getToasts, removeToast, toastCanvasNotice, toastProjectOpenSuccess, toastSuccess } from '../toastStore';

afterEach(() => getToasts().forEach(toast => removeToast(toast.id)));

it('replaces loading completion with one project-open notification and keeps other feedback', () => {
    const saved = toastSuccess('项目已保存');
    toastProjectOpenSuccess('加载完成');
    const opened = toastProjectOpenSuccess('项目已打开');
    expect(getToasts().map(toast => toast.id)).toEqual([saved, opened]);
    expect(getToasts()[1]).toMatchObject({ placement: 'canvas-top', duration: 2600, message: '项目已打开' });
});

it('coalesces save completion and save-as feedback in the same top notification', () => {
    toastProjectOpenSuccess('保存完成');
    toastProjectOpenSuccess('项目已保存');
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]).toMatchObject({ placement: 'canvas-top', message: '项目已保存' });
    toastProjectOpenSuccess('已另存为新项目');
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0].message).toBe('已另存为新项目');
});

it('keeps a download notice at the top without replacing the project notice', () => {
    toastProjectOpenSuccess('项目已保存');
    toastCanvasNotice('下载完成！成功下载 1 个文件', { duration: 6000, noticeKey: 'download' });
    expect(getToasts()).toHaveLength(2);
    expect(getToasts()[1]).toMatchObject({ placement: 'canvas-top', noticeKey: 'download', duration: 6000 });
    toastCanvasNotice('下载完成！成功下载 2 个文件', { noticeKey: 'download' });
    expect(getToasts().filter(toast => toast.noticeKey === 'download')).toHaveLength(1);
    expect(getToasts().some(toast => toast.message === '项目已保存')).toBe(true);
});
