import { describe, it, expect, vi } from 'vitest';
import { createDownloadNotifications, downloadFolderHint, type DownloadNotificationPorts } from '../downloadNotifications';

function fixture() {
    let cancelled = false;
    const ports: DownloadNotificationPorts = {
        loading: vi.fn(() => 'download-1'), update: vi.fn(), remove: vi.fn(),
        success: vi.fn(), error: vi.fn(), folderHint: vi.fn(() => 'folder'),
        isCancelled: () => cancelled, cancel: vi.fn(() => { cancelled = true; }),
    };
    return { ports, controller: createDownloadNotifications(() => ports) };
}
describe('download notification ownership', () => {
    it('starts and updates the owned notification', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadStart(3); c.onDownloadProgress(1, 3, 'image.png');
        expect(ports.loading).toHaveBeenCalledWith('正在准备下载 3 个文件...', 0);
        expect(ports.update).toHaveBeenCalledWith('download-1', { message: '正在下载 1/3: image.png', progress: 33 });
    });
    it('ignores progress without an owned notification', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadProgress(1, 2, 'a'); expect(ports.update).not.toHaveBeenCalled();
    });
    it('clears on success and preserves completion duration', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadStart(2); c.onDownloadComplete(2, 0); c.onDownloadProgress(2, 2, 'a');
        expect(ports.remove).toHaveBeenCalledOnce();
        expect(ports.success).toHaveBeenCalledWith('下载完成！成功下载 2 个文件\nfolder', 6000);
        expect(ports.update).not.toHaveBeenCalled();
    });
    it('reports partial failures', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadComplete(1, 2);
        expect(ports.error).toHaveBeenCalledWith('下载完成：成功 1 个，失败 2 个\nfolder', 6000);
    });
    it('cancels only the matching close event, once', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadStart(1); c.close(); c.close('other');
        expect(ports.cancel).not.toHaveBeenCalled();
        c.close('download-1'); c.close('download-1');
        expect(ports.cancel).toHaveBeenCalledOnce();
        expect(ports.remove).not.toHaveBeenCalled();
    });
    it('explicit abort cancels and removes the toast; late completion stays silent', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadStart(1); c.abort(); c.onDownloadComplete(0, 0); c.onDownloadError('late');
        expect(ports.cancel).toHaveBeenCalledOnce(); expect(ports.remove).toHaveBeenCalledOnce();
        expect(ports.success).not.toHaveBeenCalled(); expect(ports.error).not.toHaveBeenCalled();
        expect(ports.folderHint).not.toHaveBeenCalled();
    });
    it('error clears notification; empty errors stay silent', () => {
        const { ports, controller: c } = fixture();
        c.onDownloadStart(1); c.onDownloadError('failed'); c.onDownloadError('');
        expect(ports.error).toHaveBeenCalledExactlyOnceWith('failed'); expect(ports.remove).toHaveBeenCalledOnce();
    });
    it('stable callbacks read the latest bindings', () => {
        const first = fixture(), second = fixture();
        let current = first.ports;
        const c = createDownloadNotifications(() => current);
        c.onDownloadStart(1); current = second.ports; c.abort();
        expect(first.ports.cancel).not.toHaveBeenCalled();
        expect(second.ports.cancel).toHaveBeenCalledOnce();
        expect(second.ports.remove).toHaveBeenCalledWith('download-1');
    });
    it.each([
        ['Windows', '文档\\Qiaodoumayi_Media'], ['Macintosh', '文稿/Qiaodoumayi_Media'],
        ['Linux', 'Documents/Qiaodoumayi_Media'], ['other', '浏览器默认下载文件夹'],
    ])('preserves folder hint for %s', (agent, hint) => {
        expect(downloadFolderHint(null, agent)).toContain(hint);
        expect(downloadFolderHint('custom', agent)).toBe('文件已保存到「custom」');
    });
});
