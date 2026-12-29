import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ToastContainer } from '../components/UI/Toast';
import { createDownloadNotifications, downloadFolderHint } from '../app/download/downloadNotifications';
import { getToasts, removeToast, toastLoading, toastCanvasNotice, toastProjectOpenSuccess, updateToast } from '../utils/toastStore';
import { setUiLanguage, tUi } from './uiLanguage';

afterEach(async () => {
    getToasts().forEach(toast => removeToast(toast.id));
    await setUiLanguage('zh-CN');
});

describe('project and download notification language', () => {
    it.each([
        ['zh-CN', '项目已打开', '正在下载', '下载完成！成功下载'],
        ['en', 'Project opened', 'Downloading', 'Download complete!'],
        ['ja', 'プロジェクトを開きました', 'ダウンロード中', 'ダウンロード完了！'],
        ['ko', '프로젝트를 열었습니다', '다운로드 중', '다운로드 완료!'],
    ] as const)('renders stored project and download messages in %s without changing their state', async (language, opened, downloading, complete) => {
        toastProjectOpenSuccess('项目已打开');
        const fileName = '项目已打开 {2} @1.png';
        const directory = 'D:\\保存\\下载完成 {0}';
        const notifications = createDownloadNotifications(() => ({
            loading: toastLoading, update: updateToast, remove: removeToast,
            success: message => toastCanvasNotice(message, { noticeKey: 'download' }),
            error: message => toastCanvasNotice(message, { noticeKey: 'download', type: 'error' }),
            isCancelled: () => false, cancel: () => {},
            folderHint: () => downloadFolderHint(directory, 'Windows'),
        }));
        notifications.onDownloadStart(3);
        notifications.onDownloadProgress(1, 3, fileName);
        const before = JSON.stringify(getToasts());
        await setUiLanguage(language);
        let markup = renderToStaticMarkup(<ToastContainer isDark />);
        expect(markup).toContain(opened);
        expect(markup).toContain(`${downloading} 1/3: ${fileName}`);
        expect(JSON.stringify(getToasts())).toBe(before);
        notifications.onDownloadComplete(3, 0);
        const completed = JSON.stringify(getToasts());
        markup = renderToStaticMarkup(<ToastContainer isDark />);
        expect(markup).toContain(complete);
        expect(markup).toContain(directory);
        if (language !== 'zh-CN') expect(markup).not.toContain('文件已保存到');
        await setUiLanguage('zh-CN');
        expect(renderToStaticMarkup(<ToastContainer isDark />)).toContain('文件已保存到');
        expect(JSON.stringify(getToasts())).toBe(completed);
    });

    it.each(['en', 'ja', 'ko'] as const)('translates complete folder hints in %s while preserving filenames, paths and line breaks', async language => {
        await setUiLanguage(language);
        const filename = '取消 {1}\n保存 @2.png';
        for (const agent of ['Windows', 'Macintosh', 'Linux', 'other']) {
            for (const directory of [null, 'D:\\取消\\项目已打开 {2}']) {
                const hint = downloadFolderHint(directory, agent);
                const success = tUi(`下载完成！成功下载 12 个文件\n${hint}`);
                const partial = tUi(`下载完成：成功 10 个，失败 2 个\n${hint}`);
                expect(success).toBe(`${tUi('下载完成！成功下载 {0} 个文件', 12)}\n${tUi(hint)}`);
                expect(partial).toBe(`${tUi('下载完成：成功 {0} 个，失败 {1} 个', 10, 2)}\n${tUi(hint)}`);
                expect(success).not.toContain('文件已保存到');
                if (directory) { expect(success).toContain(directory); expect(partial).toContain(directory); }
                const previewHint = hint.replace('文件已保存', '已保存').replace(/」文件夹$/, '」');
                const preview = tUi(`下载成功：${filename}\n${previewHint}`);
                expect(preview).toBe(`${tUi('下载成功：{0}', filename)}\n${tUi(previewHint)}`);
                expect(preview).toContain(filename);
                expect(preview).not.toContain('已保存到');
            }
        }
    });
});
