import { useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { modelDownloadSnapshot, subscribeModelDownloads } from '../../services/modelDownloadProgress';
import { LocalModelDownloadPanel } from './LocalModelDownloadPanel';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';

export function LocalModelDownloadHost() {
    const downloads = useSyncExternalStore(subscribeModelDownloads, modelDownloadSnapshot);
    const { vars } = useStudioContentTheme();
    if (!downloads.length) return null;
    return createPortal(<aside className="local-model-download-host" style={vars as CSSProperties} aria-label="本地模型下载">
        {downloads.map(item => <div key={item.id}><h3>{item.title}</h3><LocalModelDownloadPanel progress={item.progress} onCancel={item.cancel} /></div>)}
    </aside>, document.body);
}
