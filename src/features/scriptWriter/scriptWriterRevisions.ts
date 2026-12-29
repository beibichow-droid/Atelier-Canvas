import type { ScriptProject } from '../../hooks/useScriptWriter';

export type ScriptRevisionContent = Omit<ScriptProject, 'id' | 'createdAt' | 'updatedAt' | 'revisions'>;
export type ScriptRevision = { id: string; createdAt: number; label: string; content: ScriptRevisionContent };

export function recordScriptRevision(project: ScriptProject, label: string, id: () => string, now = Date.now()): ScriptProject {
    if (!project.episodes.length && !project.extraction) return project;
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, revisions = [], ...content } = project;
    if (JSON.stringify(revisions[0]?.content) === JSON.stringify(content)) return project;
    return { ...project, revisions: [{ id: id(), createdAt: now, label, content }, ...revisions] };
}
