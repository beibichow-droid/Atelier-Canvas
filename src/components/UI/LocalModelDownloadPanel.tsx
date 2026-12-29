import { Square } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import './localModelDownload.css';

export type LocalModelDownloadProgress = { phase: string; message: string; receivedBytes: number; totalBytes: number; root?: string };

export function LocalModelDownloadPanel({ progress, onCancel, cancelLabel = '停止下载' }: {
    progress: LocalModelDownloadProgress; onCancel?: () => void; cancelLabel?: string;
}) {
    const downloading = progress.phase === 'downloading';
    const received = Math.max(0, progress.receivedBytes || 0);
    const total = Math.max(0, progress.totalBytes || 0);
    const percent = downloading && total > 0 ? Math.min(100, Math.floor(received / total * 100)) : undefined;
    return <div className="local-model-download" role="status">
        <progress max={100} value={percent} aria-label={tUi('模型下载进度')} />
        <p>{tUi(progress.message || '正在准备本地模型…')}</p>
        {downloading && <span>{percent === undefined ? tUi('已下载') : `${percent}% ·`} {(received / 1048576).toFixed(1)}{total > 0 ? ` / ${(total / 1048576).toFixed(1)}` : ''} MiB</span>}
        {progress.root && <small title={progress.root}>{progress.root}</small>}
        {onCancel && <button type="button" onClick={onCancel}><Square size={12} />{tUi(cancelLabel)}</button>}
    </div>;
}
