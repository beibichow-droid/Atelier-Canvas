import { useEffect, useRef, useState } from 'react';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';
import { Image } from 'lucide-react';
import type { ChatAgentToolStep } from '../../types';
import { resolveLocalSkillImageDisplaySrc } from '../../utils/localSkillImageDisplay';
import { isLocalSkillImageFile } from '../../utils/localSkillWorkspace';
import { tUi } from '../../i18n/uiLanguage';
import './studioHarnessReadFiles.css';

export function harnessReadPaths(steps: ChatAgentToolStep[]): string[] {
    const paths = new Map<string, string>();
    for (const step of steps) {
        if (!step.ok || step.status === 'running' || step.status === 'error' || !['read_file', 'view_image'].includes(step.tool)) continue;
        let path = step.readPath;
        // Older image reads already saved their absolute path in meta.
        if (!path && step.tool === 'view_image' && /^(?:[a-z]:[\\/]|\/)/i.test(step.meta || '')) path = step.meta;
        if (path && isLocalSkillImageFile(path)) paths.set(path.replace(/\\/g, '/').toLowerCase(), path);
    }
    return [...paths.values()];
}

function ReadFile({ path, root, onOpenPath }: { path: string; root: string; onOpenPath?: (path: string) => void }) {
    const [src, setSrc] = useState<string | null>(null);
    const name = path.replace(/\\/g, '/').split('/').pop() || path;
    useEffect(() => {
        let cancelled = false;
        setSrc(null);
        void resolveLocalSkillImageDisplaySrc(root, path, { maxDim: 320 }).then(url => {
            if (!cancelled) setSrc(url);
        }).catch(() => { /* Keep the file label when its source is unavailable. */ });
        return () => { cancelled = true; };
    }, [root, path]);
    return <button type="button" className="harness-read-file is-image" title={path} aria-label={tUi('打开图片') + ' ' + name} disabled={!onOpenPath} onClick={() => onOpenPath?.(path)}>
        {src ? <img src={src} alt={name} loading="lazy" onError={() => setSrc(null)} /> : <><Image size={20} /><span>{name}</span></>}
    </button>;
}

export function StudioHarnessReadFiles({ steps, workspaceRoot, onOpenPath }: { steps: ChatAgentToolStep[]; workspaceRoot: string; onOpenPath?: (path: string) => void }) {
    const paths = harnessReadPaths(steps);
    const scrollRef = useRef<HTMLDivElement>(null);
    useHorizontalWheelScroll(scrollRef, paths.length > 0);
    if (!paths.length) return null;
    return <div className="harness-read-files" aria-label={tUi('已读取图片')}>
        <small>{tUi('已读取图片')} · {paths.length}</small>
        <div ref={scrollRef}>{paths.map(path => <ReadFile key={path} path={path} root={workspaceRoot} onOpenPath={onOpenPath} />)}</div>
    </div>;
}
