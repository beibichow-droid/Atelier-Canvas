import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { loadStorageMediaSource } from '../../utils/storageCloudPreview';
import { trySaveHttpUrlToUserDownloadFolder } from '../../utils/lightboxDownload';
import type { StorageEntry, StorageScan } from '../../utils/storageManagement';
import { storageManagementError } from './storageManagementError';

export function StorageDownloadButton({ scan, entry, compact = false, onMessage }: {
    scan: StorageScan; entry: StorageEntry; compact?: boolean; onMessage?: (message: string) => void;
}) {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const name = entry.path.split('/').pop() || entry.path;
    if (scan.area !== 'cloud') return null;
    const download = async () => {
        setBusy(true); setMessage('');
        try {
            const source = await loadStorageMediaSource(scan, entry);
            const saved = await trySaveHttpUrlToUserDownloadFolder(source, name);
            if (!saved) throw new Error('请在桌面画布中下载，并确认下载功能可用。');
            const text = `${saved.filename} 已保存到「${saved.folder}」`;
            setMessage(text); onMessage?.(text);
        } catch (error) {
            const text = `下载失败：${storageManagementError(error)}`;
            setMessage(text); onMessage?.(text);
        } finally { setBusy(false); }
    };
    return <div className={`storage-download-action${compact ? ' is-compact' : ''}`}>
        <button type="button" className="storage-button storage-download" aria-label={`下载${name}`} title={message || '下载文件到设置中的下载目录'} disabled={busy} onClick={event => { event.stopPropagation(); void download(); }}>
            {busy ? <Loader2 className="animate-spin" /> : <Download />}{!compact && (busy ? '正在下载…' : '下载文件')}
        </button>
        {!compact && message && <p className="storage-download-message" role="status">{message}</p>}
    </div>;
}
