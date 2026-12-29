import { Music2 } from 'lucide-react';
import { useState } from 'react';
import { toDiskFile } from '../../features/projectWorkspace/workspaceDiskFiles';
import { useWorkspaceMediaUrl } from '../../features/projectWorkspace/useWorkspaceMediaUrl';
import { tUi } from '../../i18n/uiLanguage';

export function StudioWorkspaceAudioCard({ name, path, rootPath }: { name: string; path: string; rootPath: string | null }) {
    const [open, setOpen] = useState(false);
    const { url, error } = useWorkspaceMediaUrl(open ? toDiskFile(path) ?? undefined : undefined, rootPath, 'full');

    return <div className="studio-document-card">
        <Music2 size={22} aria-hidden />
        <div className="min-w-0 flex-1">
            <button type="button" className="studio-document-card__body w-full" title={path} aria-expanded={open}
                disabled={!rootPath} onClick={() => setOpen(value => !value)}>
                <strong>{name}</strong><small>{tUi('音频')}</small>
            </button>
            {open && (url ? <audio className="mt-2 w-full" controls preload="metadata" src={url} aria-label={name} />
                : <small role={error ? 'alert' : 'status'}>{error || tUi('正在读取音频…')}</small>)}
        </div>
    </div>;
}
