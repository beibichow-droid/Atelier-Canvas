import { useEffect, useRef } from 'react';
import { consumeStudioIntent, goStudioCanvas, setStudioActiveCanvasId, subscribeStudioShell } from './studioShellStore';
import { registerStudioProjectActions, STUDIO_PROJECT_DELETED_EVENT, type StudioProjectActions } from './studioProjectActions';

type StudioShellCanvasBridge = {
    isAgentMode: boolean;
    openProject: (id: string, name?: string, source?: 'switcher' | 'panel' | 'cloud') => void | Promise<void | boolean>;
    createNewCanvas: () => void;
    setAgentMode: () => void;
    sendAgentPrompt: (text: string) => void;
    projectActions: StudioProjectActions;
};

export function useStudioShellCanvasBridge({
    isAgentMode,
    openProject,
    createNewCanvas,
    setAgentMode,
    sendAgentPrompt,
    projectActions,
}: StudioShellCanvasBridge): void {
    const portsRef = useRef({ openProject, createNewCanvas, setAgentMode, sendAgentPrompt, isAgentMode });
    portsRef.current = { openProject, createNewCanvas, setAgentMode, sendAgentPrompt, isAgentMode };
    const pendingPromptRef = useRef<{ text: string; send: boolean } | null>(null);
    const projectActionsRef = useRef(projectActions);
    projectActionsRef.current = projectActions;

    useEffect(() => registerStudioProjectActions({
        rename: (id, name) => projectActionsRef.current.rename(id, name),
        delete: (id) => projectActionsRef.current.delete(id),
        close: (id) => projectActionsRef.current.close?.(id) ?? Promise.resolve(),
        onDeletedFallback: (id) => projectActionsRef.current.onDeletedFallback?.(id),
    }), []);

    useEffect(() => {
        const onDeleted = (event: Event) => {
            const id = (event as CustomEvent<{ id?: string }>).detail?.id;
            if (id) projectActionsRef.current.onDeletedFallback?.(id);
        };
        window.addEventListener(STUDIO_PROJECT_DELETED_EVENT, onDeleted);
        return () => window.removeEventListener(STUDIO_PROJECT_DELETED_EVENT, onDeleted);
    }, []);

    useEffect(() => {
        const apply = () => {
            const next = consumeStudioIntent();
            if (next.type === 'none') return;
            if (next.type === 'open-project') {
                const opened = portsRef.current.openProject(next.id, next.name, next.fromCloud ? 'cloud' : 'switcher');
                if (next.fromCloud) {
                    const projectId = next.id;
                    void Promise.resolve(opened).then((ok) => {
                        if (ok === false) return;
                        setStudioActiveCanvasId(projectId);
                        goStudioCanvas();
                    });
                }
                if (next.prompt) {
                    if (portsRef.current.isAgentMode) {
                        portsRef.current.sendAgentPrompt(next.prompt);
                    } else {
                        pendingPromptRef.current = { text: next.prompt, send: true };
                        portsRef.current.setAgentMode();
                    }
                }
                return;
            }
            if (next.type === 'new-canvas') {
                portsRef.current.createNewCanvas();
                return;
            }
            if (portsRef.current.isAgentMode) {
                portsRef.current.sendAgentPrompt(next.text);
                return;
            }
            pendingPromptRef.current = { text: next.text, send: true };
            portsRef.current.setAgentMode();
        };

        apply();
        return subscribeStudioShell(apply);
    }, []);

    useEffect(() => {
        if (!isAgentMode || !pendingPromptRef.current) return;
        const pending = pendingPromptRef.current;
        pendingPromptRef.current = null;
        if (pending.send) sendAgentPrompt(pending.text);
    }, [isAgentMode, sendAgentPrompt]);
}
