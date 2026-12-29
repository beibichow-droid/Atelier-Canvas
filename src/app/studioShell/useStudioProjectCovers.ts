import { useEffect, useState } from 'react';
import type { ProjectMeta } from '../../utils/projectStore';
import { loadStudioProjectCoverHit, type StudioProjectCoverHit } from './studioProjectCover';

export function useStudioProjectCovers(projects: ProjectMeta[]): Record<string, StudioProjectCoverHit> {
    const [covers, setCovers] = useState<Record<string, StudioProjectCoverHit>>({});
    const key = projects.map((project) => `${project.id}:${project.updatedAt}`).join('|');

    useEffect(() => {
        let cancelled = false;
        if (projects.length === 0) {
            setCovers({});
            return;
        }
        void Promise.all(
            projects.map(async (project) => [project.id, await loadStudioProjectCoverHit(project.id, project.updatedAt)] as const),
        ).then((rows) => {
            if (cancelled) return;
            const next: Record<string, StudioProjectCoverHit> = {};
            for (const [id, hit] of rows) {
                if (hit?.url) next[id] = hit;
            }
            setCovers(next);
        });
        return () => {
            cancelled = true;
        };
    }, [key]);

    return covers;
}
