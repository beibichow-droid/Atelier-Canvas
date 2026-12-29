import type { ProjectMeta } from '../../utils/projectStore';
import { isStudioHomeConversation, type StudioHomeThread } from './studioHomeThreads';

export type TrayItem = { kind: 'project' | 'chat' | 'harness'; id: string; title: string; busy: boolean };
export type TraySnapshot = { items: TrayItem[]; theme: Record<string, string | undefined> };

export function buildSystemTraySnapshot(
    projects: ProjectMeta[], threads: StudioHomeThread[], theme: TraySnapshot['theme'],
    busy: { canvas: ReadonlySet<string>; chat: ReadonlySet<string>; skill: ReadonlySet<string> },
): TraySnapshot {
    const recent = <T extends { updatedAt: number }>(items: T[]) => [...items].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);
    const visible = threads.filter(thread => !thread.archived && isStudioHomeConversation(thread));
    return {
        theme,
        items: [
            ...recent(projects).map(project => ({ kind: 'project' as const, id: project.id, title: project.name, busy: busy.canvas.has(project.id) })),
            ...recent(visible.filter(thread => thread.kind === 'chat')).map(thread => ({ kind: 'chat' as const, id: thread.id, title: thread.title, busy: busy.chat.has(thread.id) })),
            ...recent(visible.filter(thread => thread.kind === 'local-skill' && thread.rootPath)).map(thread => ({ kind: 'harness' as const, id: thread.id, title: thread.title, busy: busy.skill.has(thread.id) })),
        ],
    };
}
