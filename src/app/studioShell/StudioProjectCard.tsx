import { Plus } from 'lucide-react';
import { useProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import type { ProjectMeta } from '../../utils/projectStore';
import { formatStudioProjectTime, openStudioProject } from './studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { StudioCoverImage } from './StudioCoverImage';


function EmptyCanvasFallback() {
    return (
        <span className="studio-card-fallback is-blueprint" aria-hidden="true">
            <Plus size={18} strokeWidth={1.35} />
        </span>
    );
}

export function StudioProjectCard({
    project,
    cover,
}: {
    project: ProjectMeta;
    cover?: string | null;
}) {
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const name = privateProjectName(project.name, privacy);
    const open = () => openStudioProject(project.id, project.name);

    return (
        <div className="studio-card">
            <button type="button" className="studio-card-thumb" onClick={open} aria-label={tUi("打开 {0}", name)}>
                {!privacy && cover ? <StudioCoverImage projectId={project.id} updatedAt={project.updatedAt} url={cover} fallback={<EmptyCanvasFallback />} /> : privacy ? <span className="studio-card-fallback">◇</span> : <EmptyCanvasFallback />}
            </button>
            <div className="studio-card-meta">
                <button type="button" className="studio-card-title" onClick={open} title={name}>
                    {name}
                </button>
                <div className="studio-card-time">{tUi("编辑于 ")}{formatStudioProjectTime(project.updatedAt)} · {project.nodeCount ?? 0}{tUi(" 节点")}</div>
            </div>
        </div>
    );
}
