import { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ProjectMeta } from '../../utils/projectStore';
import { loadKnownLocalSkillWorkspaces, sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { toastError } from '../../utils/toastStore';
import { canSyncNativeWindowTheme } from '../windowTheme';
import { getStudioHomeThreads, isStudioHomeConversation, subscribeStudioHomeThreads } from './studioHomeThreads';
import { studioActivitySnapshot, subscribeStudioActivity } from './studioActivity';
import { openStudioHomeChat } from './studioHomeChat';
import { openStudioHomeLocalSkillRoot } from './studioHomeLocalSkill';
import { setStudioHomeProductMode } from './studioHomeMode';
import { goStudioHome, openStudioProject } from './studioShellStore';
import { buildSystemTraySnapshot, type TrayItem, type TraySnapshot } from './studioSystemTray';

export function useStudioSystemTray(projects: ProjectMeta[], theme: TraySnapshot['theme']): void {
    const latest = useRef({ projects, theme });
    latest.current = { projects, theme };
    const publishRef = useRef<() => void>(() => {});
    useEffect(() => publishRef.current(), [projects, theme]);

    useEffect(() => {
        if (!canSyncNativeWindowTheme(window as unknown as Parameters<typeof canSyncNativeWindowTheme>[0])) return;
        let disposed = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let previous = '';
        const stops: Array<() => void> = [];
        const publish = () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const snapshot = buildSystemTraySnapshot(latest.current.projects, getStudioHomeThreads(), latest.current.theme, studioActivitySnapshot());
                const serialized = JSON.stringify(snapshot);
                if (serialized === previous || disposed) return;
                previous = serialized;
                void invoke('sync_system_tray', { snapshot }).catch(error => {
                    previous = '';
                    console.warn('[system-tray] 同步失败', error);
                });
            }, 120);
        };
        void (async () => {
            if (!await invoke<boolean>('system_tray_available') || disposed) return;
            const stop = await getCurrentWindow().listen<Pick<TrayItem, 'kind' | 'id'>>('atelier-tray-open', ({ payload }) => {
                if (disposed) return;
                if (payload.kind === 'project') {
                    const project = latest.current.projects.find(item => item.id === payload.id);
                    if (project) openStudioProject(project.id, project.name);
                    else toastError('该项目已不在最近项目中');
                    return;
                }
                const kind = payload.kind === 'harness' ? 'local-skill' : 'chat';
                const thread = getStudioHomeThreads().find(item => item.id === payload.id && item.kind === kind && !item.archived && isStudioHomeConversation(item));
                if (!thread) { toastError('该对话已删除或归档'); publish(); return; }
                setStudioHomeProductMode(kind);
                if (kind === 'chat') openStudioHomeChat(thread.id);
                else if (thread.rootPath) openStudioHomeLocalSkillRoot(thread.rootPath, thread.id,
                    loadKnownLocalSkillWorkspaces(undefined, 'studio-home').some(path => sameLocalSkillRoot(path, thread.rootPath)));
                goStudioHome(false);
            });
            if (disposed) { stop(); return; }
            stops.push(stop, subscribeStudioHomeThreads(publish), subscribeStudioActivity(publish));
            publishRef.current = publish;
            publish();
        })().catch(error => console.warn('[system-tray] 初始化失败', error));
        return () => {
            disposed = true;
            clearTimeout(timer);
            publishRef.current = () => {};
            stops.forEach(stop => stop());
        };
    }, []);
}
